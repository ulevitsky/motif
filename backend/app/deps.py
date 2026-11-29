from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.comfy import ComfyClient
from app.db import get_session
from app.llm import LLMClient
from app.settings_svc import get_doc


def comfy_url(doc: dict) -> str:
    return doc.get("comfyui_url") or "http://127.0.0.1:8188"


async def get_comfy(session: AsyncSession = Depends(get_session)) -> ComfyClient:
    doc = await get_doc(session)
    return ComfyClient(comfy_url(doc))


async def get_llm(session: AsyncSession = Depends(get_session)) -> LLMClient:
    llm = (await get_doc(session)).get("llm") or {}
    return LLMClient(llm.get("base_url", ""), llm.get("api_key", ""), llm.get("model", ""))
