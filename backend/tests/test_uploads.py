import json
from pathlib import Path

import httpx
from sqlalchemy import select

from app.comfy import ComfyClient
from app.deps import get_comfy
from app.main import create_app
from app.models import InputImage

FIX = Path(__file__).parent / "fixtures" / "comfy"


def upload_client():
    def handler(req: httpx.Request) -> httpx.Response:
        assert req.method == "POST" and req.url.path == "/upload/image"
        return httpx.Response(200, json=json.loads((FIX / "upload_ok.json").read_text()))

    return ComfyClient("http://comfy:1", transport=httpx.MockTransport(handler))


async def test_upload_happy_path(client, data_dir):
    client.app.dependency_overrides[get_comfy] = upload_client
    r = client.post("/api/uploads", files={"file": ("cat.png", b"PNGDATA", "image/png")})
    assert r.status_code == 200
    body = r.json()
    assert body["filename"] == "cat.png"
    assert body["comfy_name"] == "cat_00001_.png"

    saved = list((data_dir / "inputs").iterdir())
    assert len(saved) == 1

    async with client.app.state.session_maker() as s:
        rows = (await s.execute(select(InputImage))).scalars().all()
    assert len(rows) == 1 and rows[0].comfy_name == "cat_00001_.png"
    del client.app.dependency_overrides[get_comfy]


def test_upload_rejects_non_image(client, data_dir):
    r = client.post("/api/uploads", files={"file": ("notes.txt", b"hello", "text/plain")})
    assert r.status_code == 400
    assert list((data_dir / "inputs").glob("*")) == [] if (data_dir / "inputs").exists() else True


def test_upload_comfy_unreachable_returns_502_no_orphan(client, data_dir):
    from app.comfy import ComfyClient

    def refuse(req):
        raise httpx.ConnectError("down", request=req)

    client.app.dependency_overrides[get_comfy] = lambda: ComfyClient(
        "http://comfy:1", transport=httpx.MockTransport(refuse)
    )
    r = client.post("/api/uploads", files={"file": ("cat.png", b"PNGDATA", "image/png")})
    assert r.status_code == 502
    assert "down" in r.json()["detail"].lower() or "comfy" in r.json()["detail"].lower()
    assert list((data_dir / "inputs").glob("*")) == []


def test_upload_rejects_oversize(client, data_dir):
    big = b"x" * (20 * 1024 * 1024 + 1)
    r = client.post("/api/uploads", files={"file": ("big.png", big, "image/png")})
    assert r.status_code == 400
