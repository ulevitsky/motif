"""Editable prompting profiles, independent of the LLM used to enhance prompts."""
import json
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ImageModel, TemplateModel, Template

# Checkpoint identities are separate from versioned enhancement profiles.
PRESETS = json.loads((Path(__file__).parent / "image-models.json").read_text())


async def seed_models(session: AsyncSession):
    if await session.scalar(select(ImageModel.id).limit(1)) is None:
        session.add_all(ImageModel(**preset) for preset in PRESETS)
        await session.commit()


async def require_model(session: AsyncSession, model_id: int) -> ImageModel:
    row = await session.get(ImageModel, model_id)
    if row is None:
        raise HTTPException(404, "image model not found")
    return row


async def guidance(session: AsyncSession, model_id: int | None, template_id: int | None) -> dict | None:
    if template_id is not None:
        if await session.get(Template, template_id) is None:
            raise HTTPException(404, "template not found")
        assignment = await session.get(TemplateModel, template_id)
        if model_id is None and assignment:
            model_id = assignment.model_id
    if model_id is None:
        return None
    row = await require_model(session, model_id)
    return {"name": row.name, "positive_instructions": row.positive_instructions,
            "negative_instructions": row.negative_instructions}
