import copy
import json
from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from app.deps import get_comfy
from app.main import create_app

FIX = Path(__file__).parent / "fixtures"
TXT2IMG = json.loads((FIX / "minimal_txt2img.json").read_text())
UI_FORMAT = {"nodes": [{"id": 1, "type": "KSampler"}], "links": []}


def comfy_ok():
    from app.comfy import ComfyClient

    return ComfyClient(
        "http://comfy:1",
        transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"KSampler": {"input": {"required": {"seed": ["INT", {}]}}}})),
    )


def comfy_broken():
    from app.comfy import ComfyClient

    def refuse(req):
        raise httpx.ConnectError("offline", request=req)

    # raise inside the transport, not the dependency: dependency exceptions bypass
    # route handling, real unreachable ComfyUI looks like a connect error anyway
    return ComfyClient("http://comfy:1", transport=httpx.MockTransport(refuse))


def import_body(api_json, name="SDXL txt2img"):
    return {"name": name, "api_json": api_json}


def test_import_defaults_with_comfy_offline(client):
    client.app.dependency_overrides[get_comfy] = comfy_broken
    r = client.post("/api/templates", json=import_body(TXT2IMG))
    assert r.status_code == 200
    body = r.json()
    assert body["validated"] is False
    assert body["inpaint_shaped"] is False
    assert set(body["candidates"]) == {"6", "7"}
    assert body["slot_map"]["positive"] == ["6"]
    assert body["slot_map"]["negative"] == ["7"]
    assert body["slot_map"]["image"] is None
    assert "seed" in body["slot_map"]["params"]
    del client.app.dependency_overrides[get_comfy]


def test_import_validated_when_comfy_reachable(client):
    client.app.dependency_overrides[get_comfy] = comfy_ok
    r = client.post("/api/templates", json=import_body(TXT2IMG))
    assert r.json()["validated"] is True
    del client.app.dependency_overrides[get_comfy]


def test_import_rejects_ui_format(client):
    client.app.dependency_overrides[get_comfy] = comfy_broken
    r = client.post("/api/templates", json=import_body(UI_FORMAT))
    assert r.status_code == 400
    assert "Save (API format)" in r.json()["detail"]
    del client.app.dependency_overrides[get_comfy]


def test_inpaint_shaped_flag(client):
    client.app.dependency_overrides[get_comfy] = comfy_broken
    w = copy.deepcopy(TXT2IMG)
    w["12"] = {"class_type": "LoadImageMask", "inputs": {"image": "mask.png"}}
    r = client.post("/api/templates", json=import_body(w, "inpaint"))
    assert r.json()["inpaint_shaped"] is True
    del client.app.dependency_overrides[get_comfy]


def test_list_get_put_slots_delete(client):
    client.app.dependency_overrides[get_comfy] = comfy_broken
    tid = client.post("/api/templates", json=import_body(TXT2IMG)).json()["id"]

    listing = client.get("/api/templates").json()
    assert [t["id"] for t in listing] == [tid]

    detail = client.get(f"/api/templates/{tid}").json()
    assert detail["api_json"]["6"]["inputs"]["text"] == "PositivePrompt"

    sm = copy.deepcopy(detail["slot_map"])
    sm["positive"] = ["7"]
    r = client.put(f"/api/templates/{tid}/slots", json=sm)
    assert r.status_code == 200
    assert client.get(f"/api/templates/{tid}").json()["slot_map"]["positive"] == ["7"]

    assert client.delete(f"/api/templates/{tid}").status_code == 204
    assert client.get(f"/api/templates/{tid}").status_code == 404
    del client.app.dependency_overrides[get_comfy]


def test_put_slots_rejects_unknown_nodes_and_inputs(client):
    client.app.dependency_overrides[get_comfy] = comfy_broken
    tid = client.post("/api/templates", json=import_body(TXT2IMG)).json()["id"]
    sm = client.get(f"/api/templates/{tid}").json()["slot_map"]

    bad_node = copy.deepcopy(sm)
    bad_node["positive"] = ["999"]
    r = client.put(f"/api/templates/{tid}/slots", json=bad_node)
    assert r.status_code == 400
    assert "999" in r.json()["detail"]

    bad_input = copy.deepcopy(sm)
    bad_input["params"] = {"seed": {"node": "3", "input": "mystery", "type": "int", "default": 1}}
    r = client.put(f"/api/templates/{tid}/slots", json=bad_input)
    assert r.status_code == 400
    assert "mystery" in r.json()["detail"]

    r = client.put(f"/api/templates/{tid}/slots", json=sm)
    assert r.status_code == 200
    del client.app.dependency_overrides[get_comfy]


def test_import_malformed_shapes_get_readable_400(client):
    client.app.dependency_overrides[get_comfy] = comfy_broken
    r = client.post("/api/templates", json={"name": "x", "api_json": [1, 2]})
    assert r.status_code == 400
    assert "object" in r.json()["detail"].lower()

    r = client.post(
        "/api/templates",
        json={"name": "x", "api_json": {"1": "node", "2": {"class_type": "KSampler", "inputs": {}}}},
    )
    assert r.status_code == 400
    assert '"1"' in r.json()["detail"]

    r = client.post("/api/templates", json={"name": "x", "api_json": {"nodes": [], "links": []}})
    assert r.status_code == 400
    assert "Save (API format)" in r.json()["detail"]
    del client.app.dependency_overrides[get_comfy]


def test_object_info_passthrough(client):
    client.app.dependency_overrides[get_comfy] = comfy_ok
    r = client.get("/api/templates/object-info/KSampler")
    assert r.status_code == 200
    assert "KSampler" in r.json()
    del client.app.dependency_overrides[get_comfy]
