import json
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from app.comfy import ComfyClient, ComfyError
from app.deps import get_comfy
from app.main import create_app

FIXTURES = Path(__file__).parent / "fixtures" / "comfy"


def load(name: str) -> dict:
    return json.loads((FIXTURES / name).read_text())


def handler(request: httpx.Request) -> httpx.Response:
    path = request.url.path
    if request.method == "POST" and path == "/prompt":
        if b'"bad"' in request.content:
            return httpx.Response(400, json=load("queue_node_error.json"))
        return httpx.Response(200, json=load("queue_ok.json"))
    if request.method == "GET" and path == "/history/p-1":
        return httpx.Response(200, json=load("history_success.json"))
    if request.method == "GET" and path == "/history/gone":
        return httpx.Response(200, json={})
    if request.method == "GET" and path == "/view":
        return httpx.Response(200, content=b"PNGDATA", headers={"content-type": "image/png"})
    if request.method == "POST" and path == "/upload/image":
        return httpx.Response(200, json=load("upload_ok.json"))
    if request.method == "GET" and path == "/object_info":
        return httpx.Response(200, json={"KSampler": {"input": {"required": {"seed": ["INT", {}]}}}})
    if request.method == "GET" and path == "/object_info/KSampler":
        return httpx.Response(
            200, json={"KSampler": {"input": {"required": {"seed": ["INT", {"default": 0}]}}}}
        )
    raise AssertionError(f"unexpected {request.method} {path}")


def make_client(base: str = "http://comfy:1") -> ComfyClient:
    return ComfyClient(base, transport=httpx.MockTransport(handler))


async def test_queue_prompt_returns_id():
    assert await make_client().queue_prompt({"1": {"class_type": "KSampler", "inputs": {}}}) == "p-1"


async def test_queue_prompt_400_raises_with_node_detail():
    with pytest.raises(ComfyError) as e:
        await make_client().queue_prompt({"1": {"inputs": {"bad": True}}})
    assert e.value.node_errors.get("3")
    assert "3" in e.value.detail
    assert "Value not in list" in e.value.detail


async def test_get_history_present_and_absent():
    c = make_client()
    entry = await c.get_history("p-1")
    assert entry["status"]["status_str"] == "success"
    assert await c.get_history("gone") is None


def test_extract_output_images():
    entry = load("history_success.json")["p-1"]
    assert ComfyClient.extract_output_images(entry) == [
        {"node_id": "9", "filename": "ComfyUI_0001_.png", "subfolder": "", "type": "output"}
    ]
    assert ComfyClient.extract_output_images(load("empty_outputs.json")["p-1"]) == []


async def test_fetch_image_returns_bytes():
    assert await make_client().fetch_image({"filename": "x.png", "subfolder": "", "type": "output"}) == b"PNGDATA"


async def test_upload_image_returns_name():
    assert await make_client().upload_image(b"data", "cat.png", "image/png") == "cat_00001_.png"


async def test_get_object_info_hits_node_path():
    info = await make_client().get_object_info("KSampler")
    assert "KSampler" in info


def _client_with(override):
    app = create_app()
    app.dependency_overrides[get_comfy] = override
    return TestClient(app)


def test_test_comfyui_route():
    with _client_with(lambda: make_client()) as c:
        r = c.post("/api/settings/test-comfyui")
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True

    # on-screen values: an explicit URL beats the saved/DI one
    with _client_with(lambda: make_client()) as c:
        body = c.post("/api/settings/test-comfyui", json={"comfyui_url": "http://127.0.0.1:1"}).json()
    assert body["ok"] is False
    assert body["detail"]

    def broken():
        return ComfyClient("http://comfy:1", transport=httpx.MockTransport(lambda req: httpx.Response(500)))

    with _client_with(broken) as c:
        r = c.post("/api/settings/test-comfyui")
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is False
    assert body["detail"]


def _raise_timeout(req):
    raise httpx.ConnectTimeout("")  # httpx connect errors often stringify empty


def test_test_comfyui_connect_timeout_detail_is_not_empty():
    def broken():
        return ComfyClient("http://comfy:1", transport=httpx.MockTransport(_raise_timeout))

    with _client_with(broken) as c:
        body = c.post("/api/settings/test-comfyui").json()
    assert body["ok"] is False
    assert body["detail"] == "ConnectTimeout"
