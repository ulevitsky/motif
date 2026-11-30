import logging

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from typing import Any

from app.comfy import ComfyClient
from app.db import get_session
from app.deps import get_comfy
from app.image_models import require_model
from app.models import Template, TemplateModel
from app.templates_svc import create, detail, slot_map_in, slot_map_out

logger = logging.getLogger(__name__)
router = APIRouter()


class ParamIn(BaseModel):
    node: str
    input: str
    type: str
    default: float | int | str | None = None


class SlotMapIn(BaseModel):
    model_id: int | None = None
    positive: list[str] = []
    negative: list[str] = []
    image: str | None = None
    params: dict[str, ParamIn] = {}


class TemplateIn(BaseModel):
    name: str
    api_json: Any = None
    model_id: int | None = None


async def _row(session: AsyncSession, template_id: int) -> Template:
    row = await session.get(Template, template_id)
    if row is None:
        raise HTTPException(status_code=404, detail="template not found")
    return row


@router.get("/api/templates")
async def list_templates(session: AsyncSession = Depends(get_session)):
    rows = (await session.execute(select(Template).order_by(Template.id))).scalars().all()
    return [await detail(session, r) for r in rows]


# registered before /{template_id} so "object-info" never matches an id
@router.get("/api/templates/object-info/{node_class}")
async def object_info(node_class: str, comfy: ComfyClient = Depends(get_comfy)):
    try:
        return await comfy.get_object_info(node_class)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(e))


@router.get("/api/templates/{template_id}")
async def read_template(template_id: int, session: AsyncSession = Depends(get_session)):
    return await detail(session, await _row(session, template_id), with_api_json=True)


@router.post("/api/templates")
async def import_template(
    body: TemplateIn,
    session: AsyncSession = Depends(get_session),
    comfy: ComfyClient = Depends(get_comfy),
):
    if not isinstance(body.api_json, dict):
        raise HTTPException(
            status_code=400,
            detail="Workflow JSON must be a top-level object of node id → node (Save (API format) export)",
        )
    if body.model_id is not None:
        await require_model(session, body.model_id)
    try:
        return await create(session, comfy, body.name, body.api_json, body.model_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        logger.exception("template import failed")  # full traceback in server logs
        raise HTTPException(status_code=400, detail="Import failed — malformed workflow JSON")


@router.put("/api/templates/{template_id}/slots")
async def put_slots(template_id: int, body: SlotMapIn, session: AsyncSession = Depends(get_session)):
    row = await _row(session, template_id)
    sm = slot_map_in(body.model_dump())
    api_json = row.api_json
    node_ids = [*sm.positive, *sm.negative, *( [sm.image] if sm.image else [] )]
    node_ids += [p.node for p in sm.params.values()]
    for node_id in node_ids:
        if node_id not in api_json:
            raise HTTPException(status_code=400, detail=f"node {node_id} is not in this workflow")
    for name, p in sm.params.items():
        if p.input not in (api_json[p.node].get("inputs") or {}):
            raise HTTPException(
                status_code=400,
                detail=f"input '{p.input}' does not exist on node {p.node} ({api_json[p.node].get('class_type')})",
            )
    if "model_id" in body.model_fields_set:
        await _assign_model(session, template_id, body.model_id)
    row.slot_map = slot_map_out(sm)
    await session.commit()
    return await detail(session, row)


@router.delete("/api/templates/{template_id}")
async def delete_template(template_id: int, session: AsyncSession = Depends(get_session)):
    row = await _row(session, template_id)
    await session.delete(row)
    await session.commit()
    return Response(status_code=204)


class ModelAssignmentIn(BaseModel):
    model_id: int | None = None


@router.put("/api/templates/{template_id}/model")
async def assign_model(template_id: int, body: ModelAssignmentIn, session: AsyncSession = Depends(get_session)):
    row = await _row(session, template_id)
    await _assign_model(session, template_id, body.model_id)
    await session.commit()
    return await detail(session, row)


async def _assign_model(session: AsyncSession, template_id: int, model_id: int | None):
    if model_id is not None:
        await require_model(session, model_id)
    assignment = await session.get(TemplateModel, template_id)
    if model_id is None:
        if assignment:
            await session.delete(assignment)
    elif assignment:
        assignment.model_id = model_id
    else:
        session.add(TemplateModel(template_id=template_id, model_id=model_id))
