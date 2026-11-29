from fastapi import APIRouter, Depends, HTTPException, UploadFile
import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.comfy import ComfyClient, ComfyError
from app.db import data_dir, get_session
from app.deps import get_comfy
from app.uploads_svc import MAX_BYTES, save_upload

router = APIRouter(tags=["uploads"])


def _is_image(mime: str | None) -> bool:
    return bool(mime) and mime.startswith("image/")


@router.post("/api/uploads")
async def upload(
    file: UploadFile,
    session: AsyncSession = Depends(get_session),
    comfy: ComfyClient = Depends(get_comfy),
):
    if not _is_image(file.content_type):
        raise HTTPException(status_code=400, detail="Only image uploads are allowed")
    data = await file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=400, detail="File exceeds the 20 MB limit")
    try:
        return await save_upload(session, comfy, data_dir(), file.filename or "upload", file.content_type, data)
    except (httpx.HTTPError, ComfyError) as e:
        raise HTTPException(status_code=502, detail=f"ComfyUI upload failed: {e}")
