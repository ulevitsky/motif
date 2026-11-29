import asyncio
import copy
import mimetypes
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.comfy import ComfyClient, ComfyError, ImageRef
from app.deps import comfy_url
from app.models import Generation, GenerationImage, InputImage, Template
from app.templates_svc import slot_map_in
from app.workflow import render

# generation_id -> poller task, cleaned up on app shutdown and poll exit
ACTIVE: dict[int, asyncio.Task] = {}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _messages_text(entry: dict) -> str:
    parts: list[str] = []
    for msg in (entry.get("status") or {}).get("messages") or []:
        if isinstance(msg, list) and len(msg) == 2 and msg[0] == "execution_error":
            data = msg[1] or {}
            parts.append(str(data.get("error_message") or data.get("node_type") or ""))
        elif isinstance(msg, dict) and msg.get("type") == "execution_error":
            data = msg.get("data") or {}
            parts.append(str(data.get("error_message") or data.get("node_type") or ""))
            # dict form tolerated alongside the real [type, data] wire format
    text = " | ".join(p for p in parts if p)
    return text or "ComfyUI reported an error"


async def submit(session: AsyncSession, comfy: ComfyClient, body: dict) -> Generation:
    template = await session.get(Template, body["template_id"])
    if template is None:
        raise HTTPException(status_code=404, detail="template not found")
    if template.inpaint_shaped:
        raise HTTPException(status_code=400, detail="Inpainting templates are not supported in v1")
    input_image_id = body.get("input_image_id")
    image_name = None
    if input_image_id is not None:
        inp = await session.get(InputImage, input_image_id)
        if inp is None:
            raise HTTPException(status_code=404, detail="input image not found")
        image_name = inp.comfy_name
    sm = slot_map_in(template.slot_map)
    params_body = dict(body.get("params") or {})
    # an absent seed means randomize (the UI default)
    render_params = {**params_body}
    if "seed" in sm.params:
        render_params["seed"] = params_body.get("seed")
    wf = render(
        template.api_json,
        sm,
        positive=body["positive"],
        negative=body["negative"],
        params=render_params,
        image_name=image_name,
    )
    seed_resolved = None
    seed_param = sm.params.get("seed")
    if seed_param is not None:
        seed_resolved = wf[seed_param.node]["inputs"][seed_param.input]
    row = Generation(
        pair_version_id=body.get("pair_version_id"),
        positive=body["positive"],
        negative=body["negative"],
        template_id=template.id,
        input_image_id=input_image_id,
        params_json={
            "params": params_body,
            "seed_resolved": seed_resolved,
            "image_node": sm.image,
            "input_image_id": input_image_id,
        },
        rendered_json=wf,
        status="queued",
    )
    session.add(row)
    await session.commit()
    return row


async def queue_and_start(
    session: AsyncSession,
    row: Generation,
    comfy: ComfyClient,
    session_factory,
    data_dir: Path,
) -> Generation:
    try:
        pid = await comfy.queue_prompt(row.rendered_json)
    except (ComfyError, httpx.HTTPError) as e:
        row.status = "error"
        row.error = getattr(e, "detail", str(e))
        await session.commit()
        return row
    row.comfy_prompt_id = pid
    await session.commit()
    spawn_poller(row.id, pid, session_factory, comfy, data_dir)
    return row


async def _finish(session_factory, comfy: ComfyClient, generation_id: int, entry: dict, data_dir: Path) -> None:
    status_str = (entry.get("status") or {}).get("status_str", "success")
    error_text = _messages_text(entry) if status_str == "error" else None
    images: list[ImageRef] = ComfyClient.extract_output_images(entry) if error_text is None else []
    async with session_factory() as session:
        row = await session.get(Generation, generation_id)
        if row is None:
            return
        row.finished_at = _now()
        if error_text is not None:
            row.status = "error"
            row.error = error_text
        else:
            row.status = "done"
            out_dir = Path(data_dir) / "images" / str(generation_id)
            out_dir.mkdir(parents=True, exist_ok=True)
            for ref in images:
                try:
                    data = await comfy.fetch_image(ref)
                except (httpx.HTTPError, ComfyError) as e:
                    # ComfyUI purged its outputs or unreachable: the job is over
                    row.status = "error"
                    row.error = f"Failed to fetch result image {ref['filename']}: {e}"
                    await session.commit()
                    return
                fp = out_dir / Path(ref["filename"]).name
                fp.write_bytes(data)
                session.add(
                    GenerationImage(
                        generation_id=generation_id,
                        filename=ref["filename"],
                        path=str(fp),
                        meta={"node_id": ref["node_id"], "subfolder": ref["subfolder"], "type": ref["type"]},
                    )
                )
        await session.commit()


async def _mark_running(session_factory, generation_id: int) -> None:
    async with session_factory() as session:
        row = await session.get(Generation, generation_id)
        if row is not None and row.status == "queued":
            row.status = "running"
            await session.commit()


async def poll(
    generation_id: int,
    prompt_id: str,
    session_factory,
    comfy: ComfyClient,
    data_dir: Path,
    lost_after_s: float = 600,
    interval_s: float = 1.0,
) -> None:
    started = time.monotonic()
    marked_running = False
    try:
        while True:
            try:
                entry = await comfy.get_history(prompt_id)
                in_queue = await comfy.in_queue(prompt_id)
            except (ComfyError, httpx.HTTPError):
                await asyncio.sleep(interval_s)  # transient failure: keep polling, no lost marking
                continue
            if entry is not None:
                await _finish(session_factory, comfy, generation_id, entry, data_dir)
                return
            if in_queue and not marked_running:
                marked_running = True
                await _mark_running(session_factory, generation_id)
            if not in_queue and time.monotonic() - started > lost_after_s:
                async with session_factory() as session:
                    row = await session.get(Generation, generation_id)
                    if row is not None:
                        row.status = "lost"
                        row.error = "ComfyUI has no record of this job"
                        await session.commit()
                return
            await asyncio.sleep(interval_s)
    finally:
        ACTIVE.pop(generation_id, None)


def spawn_poller(generation_id: int, prompt_id: str, session_factory, comfy: ComfyClient, data_dir: Path) -> asyncio.Task:
    task = asyncio.create_task(poll(generation_id, prompt_id, session_factory, comfy, data_dir))
    ACTIVE[generation_id] = task
    return task


async def cancel_pollers() -> None:
    tasks = list(ACTIVE.values())
    ACTIVE.clear()
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)


async def recover_pending(app) -> list[int]:
    out: list[int] = []
    async with app.state.session_maker() as session:
        from app.settings_svc import get_doc

        doc = await get_doc(session)
        comfy = ComfyClient(comfy_url(doc))
        rows = (
            await session.execute(
                select(Generation).where(Generation.status.in_(["queued", "running"])).order_by(Generation.id)
            )
        ).scalars().all()
        for row in rows:
            if not row.comfy_prompt_id:
                continue
            spawn_poller(row.id, row.comfy_prompt_id, app.state.session_maker, comfy, app.state.data_dir)
            out.append(row.id)
    return out


async def rerun(
    session: AsyncSession, session_factory, comfy: ComfyClient, data_dir: Path, generation_id: int
) -> Generation | None:
    row = await session.get(Generation, generation_id)
    if row is None:
        return None
    rendered = copy.deepcopy(row.rendered_json)
    pjson = dict(row.params_json or {})
    image_node = pjson.get("image_node")
    if row.input_image_id is not None and image_node:
        inp = await session.get(InputImage, row.input_image_id)
        if inp is not None and Path(inp.path).exists():
            mime = mimetypes.guess_type(inp.path)[0] or "image/png"
            new_name = await comfy.upload_image(Path(inp.path).read_bytes(), Path(inp.path).name, mime)
            current = (rendered.get(image_node) or {}).get("inputs", {}).get("image")
            if new_name and new_name != current:
                rendered[image_node]["inputs"]["image"] = new_name
    new_row = Generation(
        pair_version_id=row.pair_version_id,
        positive=row.positive,
        negative=row.negative,
        template_id=row.template_id,
        input_image_id=row.input_image_id,
        params_json=row.params_json,
        rendered_json=rendered,
        status="queued",
    )
    session.add(new_row)
    await session.commit()
    await queue_and_start(session, new_row, comfy, session_factory, data_dir)
    return new_row


async def generation_out(session: AsyncSession, row: Generation) -> dict:
    images = (
        await session.execute(
            select(GenerationImage).where(GenerationImage.generation_id == row.id).order_by(GenerationImage.id)
        )
    ).scalars().all()
    template_name = None
    if row.template_id is not None:
        tpl = await session.get(Template, row.template_id)
        template_name = tpl.name if tpl else None
    pjson = row.params_json or {}
    return {
        "id": row.id,
        "status": row.status,
        "created_at": row.created_at.isoformat(),
        "finished_at": row.finished_at.isoformat() if row.finished_at else None,
        "positive": row.positive,
        "negative": row.negative,
        "pair_version_id": row.pair_version_id,
        "template_id": row.template_id,
        "template_name": template_name,
        "error": row.error,
        "params": pjson.get("params", {}),
        "seed": pjson.get("seed_resolved"),
        "images": [
            {"id": img.id, "url": f"/api/generations/{row.id}/images/{i}", "meta": img.meta}
            for i, img in enumerate(images)
        ],
    }
