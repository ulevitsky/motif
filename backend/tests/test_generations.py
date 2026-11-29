import asyncio
import copy
import json
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.comfy import ComfyClient
from app.db import make_engine, make_session_maker
from app.deps import get_comfy
from app.generations_svc import poll, recover_pending
from app.main import create_app

FIX = Path(__file__).parent / "fixtures"
TXT2IMG = json.loads((FIX / "minimal_txt2img.json").read_text())
HISTORY_SUCCESS = json.loads((FIX / "comfy/history_success.json").read_text())
HISTORY_ERROR = json.loads((FIX / "comfy/history_error.json").read_text())
EMPTY_OUTPUTS = json.loads((FIX / "comfy/empty_outputs.json").read_text())


def fresh_state():
    return {
        "history": {},
        "queues": {"queue_running": [], "queue_pending": []},
        "prompt_calls": [],
        "uploads": 0,
        "upload_name": "cat_00001_.png",
        "fail_next": False,
        "view_fail": False,
    }


def make_handler(state):
    def handler(req: httpx.Request) -> httpx.Response:
        path = req.url.path
        if req.method == "POST" and path == "/prompt":
            if state["fail_next"]:
                return httpx.Response(
                    400, json=json.loads((FIX / "comfy/queue_node_error.json").read_text())
                )
            pid = f"p-{len(state['prompt_calls']) + 1}"
            state["prompt_calls"].append(json.loads(req.content))
            return httpx.Response(200, json={"prompt_id": pid, "number": len(state["prompt_calls"]), "node_errors": {}})
        if req.method == "GET" and path.startswith("/history/"):
            pid = path.rsplit("/", 1)[1]
            entry = state["history"].get(pid)
            return httpx.Response(200, json={pid: entry} if entry else {})
        if req.method == "GET" and path == "/queue":
            return httpx.Response(200, json=state["queues"])
        if req.method == "GET" and path == "/view":
            if state["view_fail"]:
                return httpx.Response(500, text="purged")
            return httpx.Response(200, content=b"IMGDATA", headers={"content-type": "image/png"})
        if req.method == "POST" and path == "/upload/image":
            state["uploads"] += 1
            return httpx.Response(200, json={"name": state["upload_name"], "subfolder": "", "type": "input"})
        raise AssertionError(f"unexpected {req.method} {path}")

    return handler


def make_comfy(state):
    return ComfyClient("http://comfy:1", transport=httpx.MockTransport(make_handler(state)))


def mount(client, state):
    comfy = make_comfy(state)
    client.app.dependency_overrides[get_comfy] = lambda: comfy
    return comfy


def import_template(client, api_json=TXT2IMG, name="t"):
    return client.post("/api/templates", json={"name": name, "api_json": api_json}).json()["id"]


def gen_body(tid, **kw):
    body = {"template_id": tid, "positive": "GOOD", "negative": "BAD", "params": {}}
    body.update(kw)
    return body


def wait_status(client, gid, statuses, tries=300):
    body = {}
    for _ in range(tries):
        body = client.get(f"/api/generations/{gid}").json()
        if body.get("status") in statuses:
            return body
        time.sleep(0.02)
    return body


def test_submit_completes_and_archives_images(client, data_dir):
    state = fresh_state()
    mount(client, state)
    tid = import_template(client)
    state["history"] = {"p-1": HISTORY_SUCCESS["p-1"]}
    r = client.post("/api/generations", json=gen_body(tid))
    assert r.status_code == 201
    assert r.json()["status"] == "queued"
    gid = r.json()["id"]
    assert state["prompt_calls"][0]["prompt"]["6"]["inputs"]["text"] == "GOOD"
    assert state["prompt_calls"][0]["prompt"]["7"]["inputs"]["text"] == "BAD"

    body = wait_status(client, gid, {"done"})
    assert body["status"] == "done"
    assert len(body["images"]) == 1
    assert body["images"][0]["url"].endswith(f"/api/generations/{gid}/images/0")
    assert body["images"][0]["meta"]["node_id"] == "9"
    assert isinstance(body["seed"], int)
    assert body["seed"] != TXT2IMG["3"]["inputs"]["seed"]  # randomized, not the template default

    files = list((data_dir / "images" / str(gid)).iterdir())
    assert len(files) == 1


def test_submit_validation_error_records_node_errors(client):
    state = fresh_state()
    mount(client, state)
    tid = import_template(client)
    state["fail_next"] = True
    r = client.post("/api/generations", json=gen_body(tid))
    assert r.status_code == 201
    gid = r.json()["id"]
    body = wait_status(client, gid, {"error"})
    assert body["status"] == "error"
    assert "Value not in list" in body["error"]
    assert "3" in body["error"]


def test_history_error_finishes_with_message(client):
    state = fresh_state()
    mount(client, state)
    tid = import_template(client)
    state["history"] = {"p-1": HISTORY_ERROR["p-1"]}
    gid = client.post("/api/generations", json=gen_body(tid)).json()["id"]
    body = wait_status(client, gid, {"error"})
    assert "CUDA out of memory" in body["error"]


def test_empty_outputs_completes(client):
    state = fresh_state()
    mount(client, state)
    tid = import_template(client)
    state["history"] = {"p-1": EMPTY_OUTPUTS["p-1"]}
    gid = client.post("/api/generations", json=gen_body(tid)).json()["id"]
    body = wait_status(client, gid, {"done"})
    assert body["status"] == "done"
    assert body["images"] == []


def test_inpaint_template_rejected(client):
    state = fresh_state()
    mount(client, state)
    w = copy.deepcopy(TXT2IMG)
    w["12"] = {"class_type": "LoadImageMask", "inputs": {"image": "mask.png"}}
    tid = import_template(client, w, "inpaint")
    r = client.post("/api/generations", json=gen_body(tid))
    assert r.status_code == 400


def test_unknown_template_404(client):
    mount(client, fresh_state())
    r = client.post("/api/generations", json=gen_body(999))
    assert r.status_code == 404


def test_rerun_verbatim_after_template_delete(client):
    state = fresh_state()
    mount(client, state)
    tid = import_template(client)
    gid1 = client.post("/api/generations", json=gen_body(tid)).json()["id"]
    payload1 = copy.deepcopy(state["prompt_calls"][0]["prompt"])
    assert client.delete(f"/api/templates/{tid}").status_code == 204
    r = client.post(f"/api/generations/{gid1}/rerun")
    assert r.status_code == 201
    assert r.json()["status"] == "queued"
    assert state["prompt_calls"][1]["prompt"] == payload1


def test_rerun_reuploads_input_image_and_patches_name(client):
    state = fresh_state()
    comfy = mount(client, state)
    w = copy.deepcopy(TXT2IMG)
    del w["5"]
    w["10"] = {"class_type": "LoadImage", "inputs": {"image": "cat.png"}}
    w["11"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["10", 0], "vae": ["4", 2]}}
    w["3"]["inputs"]["latent_image"] = ["11", 0]
    tid = import_template(client, w, "img2img")
    up = client.post("/api/uploads", files={"file": ("cat.png", b"CATDATA", "image/png")})
    input_image_id = up.json()["id"]
    assert state["uploads"] == 1
    state["history"] = {"p-1": HISTORY_SUCCESS["p-1"]}
    gid1 = client.post("/api/generations", json=gen_body(tid, input_image_id=input_image_id)).json()["id"]
    wait_status(client, gid1, {"done"})

    state["upload_name"] = "cat_reup.png"
    r = client.post(f"/api/generations/{gid1}/rerun")
    assert r.status_code == 201
    assert state["uploads"] == 2  # archived input re-uploaded
    assert state["prompt_calls"][1]["prompt"]["10"]["inputs"]["image"] == "cat_reup.png"
    assert comfy is not None


def test_list_filters_and_order(client):
    state = fresh_state()
    mount(client, state)
    tid = import_template(client)
    state["history"] = {"p-1": EMPTY_OUTPUTS["p-1"]}
    gid1 = client.post("/api/generations", json=gen_body(tid)).json()["id"]
    wait_status(client, gid1, {"done"})
    gid2 = client.post("/api/generations", json=gen_body(tid)).json()["id"]

    listing = client.get("/api/generations").json()
    assert [g["id"] for g in listing] == [gid2, gid1]  # newest first
    assert client.get("/api/generations", params={"status": "done"}).json()[0]["id"] == gid1
    assert client.get("/api/generations", params={"status": "queued"}).json()[0]["id"] == gid2
    assert client.get("/api/generations", params={"template_id": tid}).json()[0]["id"] == gid2


def test_fetch_failure_marks_error_not_hang(client, data_dir):
    state = fresh_state()
    mount(client, state)
    tid = import_template(client)
    state["history"] = {"p-1": HISTORY_SUCCESS["p-1"]}
    state["view_fail"] = True  # ComfyUI purged its outputs: /view keeps failing
    gid = client.post("/api/generations", json=gen_body(tid)).json()["id"]
    body = wait_status(client, gid, {"error"}, tries=100)
    assert body["status"] == "error"
    assert "fetch" in body["error"].lower()


def test_poll_marks_running_when_comfyui_has_it_queued(client):
    state = fresh_state()
    mount(client, state)
    tid = import_template(client)
    state["queues"]["queue_running"] = [[1, "p-1", {}, {}]]
    gid = client.post("/api/generations", json=gen_body(tid)).json()["id"]
    body = wait_status(client, gid, {"running"}, tries=100)
    assert body["status"] == "running"


def test_image_file_route(client, data_dir):
    state = fresh_state()
    mount(client, state)
    tid = import_template(client)
    state["history"] = {"p-1": HISTORY_SUCCESS["p-1"]}
    gid = client.post("/api/generations", json=gen_body(tid)).json()["id"]
    wait_status(client, gid, {"done"})
    r = client.get(f"/api/generations/{gid}/images/0")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("image/")
    assert client.get(f"/api/generations/{gid}/images/5").status_code == 404


async def test_poll_marks_lost_when_comfyui_forgot_the_job(data_dir):
    # no /history entry and not in /queue past the lost window
    engine = make_engine(data_dir)
    maker = make_session_maker(engine)
    async with engine.begin() as conn:
        from app.models import Base

        await conn.run_sync(Base.metadata.create_all)
    async with maker() as session:
        from app.models import Generation

        row = Generation(
            pair_version_id=None, positive="P", negative="N", template_id=None,
            input_image_id=None, params_json={}, rendered_json={}, status="queued",
        )
        session.add(row)
        await session.commit()
        gid = row.id

    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path.startswith("/history/"):
            return httpx.Response(200, json={})
        if req.url.path == "/queue":
            return httpx.Response(200, json={"queue_running": [], "queue_pending": []})
        raise AssertionError(req.url.path)

    comfy = ComfyClient("http://comfy:1", transport=httpx.MockTransport(handler))
    await poll(gid, "g-none", maker, comfy, data_dir, lost_after_s=-1, interval_s=0)
    async with maker() as session:
        row = await session.get(Generation, gid)
        assert row.status == "lost"
    await engine.dispose()


async def test_recover_pending_spawns_pollers(client, monkeypatch):
    import app.generations_svc as gs

    spawned = []
    monkeypatch.setattr(gs, "spawn_poller", lambda gid, pid, *a, **k: spawned.append((gid, pid)))
    state = fresh_state()
    mount(client, state)
    tid = import_template(client)
    gid = client.post("/api/generations", json=gen_body(tid)).json()["id"]
    before = len(spawned)  # submit's queue_and_start already went through the stub
    out = await recover_pending(client.app)
    assert out == [gid]
    assert spawned[before:] == [(gid, "p-1")]
