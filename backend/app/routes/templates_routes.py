from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.comfy import ComfyClient
from app.db import get_session
from app.deps import get_comfy
from app.models import Template
from app.templates_svc import create, detail, slot_map_in, slot_map_out

router = APIRouter()


class ParamIn(BaseModel):
    node: str
    input: str
    type: str
    default: float | int | str | None = None


class SlotMapIn(BaseModel):
    positive: list[str] = []
    negative: list[str] = []
    image: str | None = None
    params: dict[str, ParamIn] = {}


class TemplateIn(BaseModel):
    name: str
    api_json: dict


async def _row(session: AsyncSession, template_id: int) -> Template:
    row = await session.get(Template, template_id)
    if row is None:
        raise HTTPException(status_code=404, detail="template not found")
    return row


@router.get("/api/templates")
async def list_templates(session: AsyncSession = Depends(get_session)):
    rows = (await session.execute(select(Template).order_by(Template.id))).scalars().all()
    return [detail(r) for r in rows]


# registered before /{template_id} so "object-info" never matches an id
@router.get("/api/templates/object-info/{node_class}")
async def object_info(node_class: str, comfy: ComfyClient = Depends(get_comfy)):
    try:
        return await comfy.get_object_info(node_class)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(e))


@router.get("/api/templates/{template_id}")
async def read_template(template_id: int, session: AsyncSession = Depends(get_session)):
    return detail(await _row(session, template_id), with_api_json=True)


@router.post("/api/templates")
async def import_template(
    body: TemplateIn,
    session: AsyncSession = Depends(get_session),
    comfy: ComfyClient = Depends(get_comfy),
):
    try:
        return await create(session, comfy, body.name, body.api_json)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.put("/api/templates/{template_id}/slots")
async def put_slots(template_id: int, body: SlotMapIn, session: AsyncSession = Depends(get_session)):
    row = await _row(session, template_id)
    row.slot_map = slot_map_out(slot_map_in(body.model_dump()))
    await session.commit()
    return detail(row)


@router.delete("/api/templates/{template_id}")
async def delete_template(template_id: int, session: AsyncSession = Depends(get_session)):
    row = await _row(session, template_id)
    await session.delete(row)
    await session.commit()
    return Response(status_code=204)
