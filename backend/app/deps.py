from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.comfy import ComfyClient
from app.db import get_session
from app.settings_svc import get_doc


async def get_comfy(session: AsyncSession = Depends(get_session)) -> ComfyClient:
    doc = await get_doc(session)
    return ComfyClient(doc.get("comfyui_url") or "http://127.0.0.1:8188")
