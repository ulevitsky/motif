from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.image_models import require_model
from app.models import ImageModel

router = APIRouter(prefix="/api/models", tags=["image models"])


class ModelIn(BaseModel):
    name: str = Field(min_length=1, max_length=200, pattern=r"\S")
    positive_instructions: str = ""
    negative_instructions: str = ""
    notes: str = ""
    source_url: str = ""


def detail(row: ImageModel):
    return {"id": row.id, **{field: getattr(row, field) for field in ModelIn.model_fields}}


@router.get("")
async def list_models(session: AsyncSession = Depends(get_session)):
    rows = (await session.scalars(select(ImageModel).order_by(ImageModel.id))).all()
    return [detail(row) for row in rows]


@router.post("")
async def create_model(body: ModelIn, session: AsyncSession = Depends(get_session)):
    row = ImageModel(**body.model_dump())
    session.add(row)
    await session.commit()
    return detail(row)


@router.put("/{model_id}")
async def update_model(model_id: int, body: ModelIn, session: AsyncSession = Depends(get_session)):
    row = await require_model(session, model_id)
    for key, value in body.model_dump().items():
        setattr(row, key, value)
    await session.commit()
    return detail(row)
