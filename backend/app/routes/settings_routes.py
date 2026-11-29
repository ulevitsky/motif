from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.settings_svc import get_doc, masked, save_settings

router = APIRouter(prefix="/api/settings", tags=["settings"])


class LLMIn(BaseModel):
    base_url: str | None = None
    api_key: str | None = None
    model: str | None = None


class SettingsIn(BaseModel):
    comfyui_url: str | None = None
    llm: LLMIn | None = None


@router.get("")
async def read_settings(session: AsyncSession = Depends(get_session)):
    return masked(await get_doc(session))


@router.put("")
async def update_settings(body: SettingsIn, session: AsyncSession = Depends(get_session)):
    return masked(await save_settings(session, body.model_dump()))
