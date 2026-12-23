from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from typing import Literal
from app.enhancement_providers import ProviderConfig
from sqlalchemy.ext.asyncio import AsyncSession

from app.comfy import ComfyClient
from app.db import get_session
from app.deps import get_comfy, get_llm
from app.llm import LLMClient
from app.llm_status import LLMStatus, get_llm_status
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


@router.get("/llm-status")
async def llm_status(response: Response, session: AsyncSession = Depends(get_session)) -> LLMStatus:
    response.headers["Cache-Control"] = "no-store"
    doc = await get_doc(session)
    return await get_llm_status(doc.get("llm") or {})


class ComfyTestIn(BaseModel):
    comfyui_url: str | None = None


@router.post("/test-comfyui")
async def test_comfyui(comfy: ComfyClient = Depends(get_comfy), body: ComfyTestIn | None = None):
    try:
        client = comfy
        if body and body.comfyui_url is not None:
            client = ComfyClient(body.comfyui_url)  # on-screen URL wins over saved
        await client.get_object_info()
        return {"ok": True, "detail": "ComfyUI reachable"}
    except Exception as e:  # noqa: BLE001 - the point is a readable verdict
        return {"ok": False, "detail": _verdict_detail(e)}


def _verdict_detail(e: Exception) -> str:
    msg = str(e)
    return f"{type(e).__name__}: {msg}" if msg else type(e).__name__


@router.post("/test-llm")
async def test_llm(llm: LLMClient = Depends(get_llm), body: LLMIn | None = None, session: AsyncSession = Depends(get_session)):
    try:
        if body and (body.base_url is not None or body.model is not None):
            saved = (await get_doc(session)).get("llm") or {}
            # on-screen values win; blank api key means "keep saved", like save()
            llm = LLMClient(
                body.base_url if body.base_url is not None else saved.get("base_url", ""),
                body.api_key or saved.get("api_key", ""),
                body.model if body.model is not None else saved.get("model", ""),
            )
        await llm.check_reachable()
        return {"ok": True, "detail": "LLM endpoint reachable"}
    except Exception as e:  # noqa: BLE001 - the point is a readable verdict
        return {"ok": False, "detail": _verdict_detail(e)}
