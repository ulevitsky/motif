import dataclasses

from sqlalchemy.ext.asyncio import AsyncSession

from app.comfy import ComfyClient
from app.models import ImageModel, Template, TemplateModel
from app.workflow import Param, SlotMap, scan

TYPE_MAP = {"INT": "int", "FLOAT": "float", "STRING": "str", "COMBO": "str"}


def slot_map_out(sm: SlotMap) -> dict:
    return {
        "positive": list(sm.positive),
        "negative": list(sm.negative),
        "image": sm.image,
        "params": {name: dataclasses.asdict(p) for name, p in sm.params.items()},
    }


def slot_map_in(data: dict) -> SlotMap:
    params = {
        name: Param(node=p["node"], input=p["input"], type=p["type"], default=p.get("default"))
        for name, p in (data.get("params") or {}).items()
    }
    return SlotMap(
        list(data.get("positive") or []),
        list(data.get("negative") or []),
        data.get("image"),
        params,
    )


async def _validate(comfy: ComfyClient | None, api_json: dict, sm: SlotMap) -> bool:
    if comfy is None:
        return False
    try:
        info = await comfy.get_object_info()
    except Exception:
        return False
    if not isinstance(info, dict):
        return False  # unexpected object_info shape: keep the scanned types, stay unvalidated
    for param in sm.params.values():
        cls = (api_json.get(param.node) or {}).get("class_type")
        required = (info.get(cls) or {}).get("input", {}).get("required", {})
        spec = required.get(param.input)
        if isinstance(spec, list) and spec and spec[0] in TYPE_MAP:
            param.type = TYPE_MAP[spec[0]]
    return True


async def detail(session: AsyncSession, row: Template, with_api_json: bool = False) -> dict:
    assignment = await session.get(TemplateModel, row.id)
    model = await session.get(ImageModel, assignment.model_id) if assignment else None
    result = scan(row.api_json)
    out = {
        "id": row.id,
        "name": row.name,
        "model_id": assignment.model_id if assignment else None,
        "model_name": model.name if model else None,
        "slot_map": row.slot_map,
        "candidates": result.candidates,
        "inpaint_shaped": row.inpaint_shaped,
        "validated": row.validated,
    }
    if with_api_json:
        out["api_json"] = row.api_json
    return out


async def create(session: AsyncSession, comfy: ComfyClient | None, name: str, api_json: dict, model_id: int | None = None) -> dict:
    result = scan(api_json)
    sm = result.slot_map
    validated = await _validate(comfy, api_json, sm)
    row = Template(
        name=name,
        api_json=api_json,
        slot_map=slot_map_out(sm),
        inpaint_shaped=result.inpaint_shaped,
        validated=validated,
    )
    session.add(row)
    await session.flush()
    if model_id is not None:
        session.add(TemplateModel(template_id=row.id, model_id=model_id))
    await session.commit()
    return await detail(session, row)
