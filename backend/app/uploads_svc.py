import re
import uuid
from pathlib import Path

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.comfy import ComfyClient, ComfyError
from app.models import InputImage

MAX_BYTES = 20 * 1024 * 1024


async def save_upload(
    session: AsyncSession,
    comfy: ComfyClient,
    data_dir: Path,
    filename: str,
    mime: str,
    data: bytes,
) -> dict:
    safe = re.sub(r"[^\w.\-]", "_", filename) or "upload"
    path = data_dir / "inputs" / f"{uuid.uuid4().hex}_{safe}"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    try:
        comfy_name = await comfy.upload_image(data, safe, mime)
    except (httpx.HTTPError, ComfyError):
        path.unlink(missing_ok=True)  # don't leave an orphan archive for a dead push
        raise
    row = InputImage(filename=filename, path=str(path), comfy_name=comfy_name)
    session.add(row)
    await session.commit()
    return {"id": row.id, "filename": filename, "comfy_name": comfy_name}
