from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.deps import get_comfy
from app.generations_svc import generation_out, queue_and_start, rerun, submit
from app.models import Generation, GenerationImage, PairVersion

router = APIRouter()


class GenerationIn(BaseModel):
    template_id: int
    pair_version_id: int | None = None
    positive: str
    negative: str
    input_image_id: int | None = None
    params: dict[str, Any] = {}


@router.post("/api/generations", status_code=201)
async def create_generation(
    body: GenerationIn,
    request: Request,
    session: AsyncSession = Depends(get_session),
    comfy=Depends(get_comfy),
):
    row = await submit(session, comfy, body.model_dump())
    row = await queue_and_start(session, row, comfy, request.app.state.session_maker, request.app.state.data_dir)
    return await generation_out(session, row)


@router.get("/api/generations")
async def list_generations(
    template_id: int | None = None,
    pair_id: int | None = None,
    status: str | None = None,
    session: AsyncSession = Depends(get_session),
):
    q = select(Generation).order_by(Generation.id.desc())
    if template_id is not None:
        q = q.where(Generation.template_id == template_id)
    if pair_id is not None:
        q = q.join(PairVersion, Generation.pair_version_id == PairVersion.id).where(PairVersion.pair_id == pair_id)
    if status is not None:
        q = q.where(Generation.status == status)
    rows = (await session.execute(q)).scalars().all()
    return [await generation_out(session, r) for r in rows]


@router.get("/api/generations/{generation_id}")
async def read_generation(generation_id: int, session: AsyncSession = Depends(get_session)):
    row = await session.get(Generation, generation_id)
    if row is None:
        raise HTTPException(status_code=404, detail="generation not found")
    return await generation_out(session, row)


@router.post("/api/generations/{generation_id}/rerun", status_code=201)
async def rerun_generation(
    generation_id: int,
    request: Request,
    session: AsyncSession = Depends(get_session),
    comfy=Depends(get_comfy),
):
    row = await rerun(session, request.app.state.session_maker, comfy, request.app.state.data_dir, generation_id)
    if row is None:
        raise HTTPException(status_code=404, detail="generation not found")
    return await generation_out(session, row)


@router.get("/api/generations/{generation_id}/images/{index}")
async def generation_image(generation_id: int, index: int, session: AsyncSession = Depends(get_session)):
    images = (
        await session.execute(
            select(GenerationImage)
            .where(GenerationImage.generation_id == generation_id)
            .order_by(GenerationImage.id)
        )
    ).scalars().all()
    if index < 0 or index >= len(images):
        raise HTTPException(status_code=404, detail="image not found")
    return FileResponse(images[index].path, media_type="image/png")
