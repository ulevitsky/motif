from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from typing import Literal
from app.enhancement_providers import ProviderConfig
from sqlalchemy.ext.asyncio import AsyncSession

from app.comfy import ComfyClient
from app.db import get_session
from app.deps import get_comfy, get_llm
from app.llm import LLMClient
from app.settings_svc import get_doc, masked, save_settings

router = APIRouter(prefix="/api/settings", tags=["settings"])


class LLMIn(BaseModel):
    base_url: str | None = None
    api_key: str | None = None
    model: str | None = None
    name: str | None = None
    response_format: Literal["json_schema", "json_object", "none"] | None = None
    supported_parameters: list[Literal["temperature", "max_output_tokens", "top_p", "seed"]] | None = None
    token_parameter: Literal["max_tokens", "max_completion_tokens"] | None = None


class SettingsIn(BaseModel):
    comfyui_url: str | None = None
    llm: LLMIn | None = None
    llm_providers: dict[str, ProviderConfig] | None = None


@router.get("")
async def read_settings(session: AsyncSession = Depends(get_session)):
    return masked(await get_doc(session))


@router.put("")
async def update_settings(body: SettingsIn, session: AsyncSession = Depends(get_session)):
    if body.llm_providers is not None and "default" in body.llm_providers:
        raise HTTPException(422, "default is reserved for the main LLM settings")
    return masked(await save_settings(session, body.model_dump()))


@router.post("/test-comfyui")
async def test_comfyui(comfy: ComfyClient = Depends(get_comfy)):
    try:
        await comfy.get_object_info()
        return {"ok": True, "detail": "ComfyUI reachable"}
    except Exception as e:  # noqa: BLE001 - the point is a readable verdict
        return {"ok": False, "detail": str(e)}


@router.post("/test-llm")
async def test_llm(llm: LLMClient = Depends(get_llm)):
    try:
        await llm.check_reachable()
        return {"ok": True, "detail": "LLM endpoint reachable"}
    except Exception as e:  # noqa: BLE001 - the point is a readable verdict
        return {"ok": False, "detail": str(e)}
