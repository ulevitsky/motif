import httpx
import pytest
from fastapi.testclient import TestClient

from app.deps import get_llm
from app.llm import LLMClient, LLMError
from app.main import create_app


def test_create_pair_with_version_one(client):
    r = client.post(
        "/api/pairs",
        json={"title": "Ramen", "positive": "P1", "negative": "N1", "origin": "manual"},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["title"] == "Ramen"
    assert body["current"] == {
        "version_no": 1,
        "version_id": body["current"]["version_id"],
        "positive": "P1",
        "negative": "N1",
    }


def test_add_version_and_list_detail(client):
    pid = client.post(
        "/api/pairs", json={"title": "T", "positive": "P1", "negative": "N1"}
    ).json()["id"]
    r = client.post(
        f"/api/pairs/{pid}/versions",
        json={"positive": "P2", "negative": "N2", "note": "edit", "origin": "llm_refine"},
    )
    assert r.json()["current"]["version_no"] == 2
    detail = client.get(f"/api/pairs/{pid}").json()
    versions = detail["versions"]
    assert [v["version_no"] for v in versions] == [1, 2]
    assert versions[1]["note"] == "edit"
    listing = client.get("/api/pairs").json()
    assert listing[0]["current"]["version_no"] == 2


def test_list_pairs_exposes_version_row_ids(client):
    p1 = client.post(
        "/api/pairs", json={"title": "A", "positive": "P1", "negative": "N1"}
    ).json()["id"]
    client.post(f"/api/pairs/{p1}/versions", json={"positive": "P2", "negative": "N2"})
    p2 = client.post(
        "/api/pairs", json={"title": "B", "positive": "P3", "negative": "N3"}
    ).json()["id"]
    rows = client.get("/api/pairs").json()
    a = next(p for p in rows if p["id"] == p1)
    b = next(p for p in rows if p["id"] == p2)
    # version row ids, not version_no: the two pairs' currents are distinct rows
    assert a["current"]["version_id"] != b["current"]["version_id"]
    detail = client.get(f"/api/pairs/{p1}").json()
    assert detail["current"]["version_id"] == a["current"]["version_id"]
    assert detail["versions"][1]["version_no"] == detail["current"]["version_no"] == 2
    # every version carries its own row id so the UI can link generations to it
    assert detail["versions"][0]["version_id"] != detail["versions"][1]["version_id"]


def test_expand_route_uses_llm_dependency(client):
    app = client.app

    class FakeLLM:
        async def expand(self, idea: str, guidance=None):
            return {"positive": f"pos-{idea}", "negative": "neg"}

        async def refine(self, positive, negative, instruction, guidance=None):  # pragma: no cover
            return {"positive": positive, "negative": negative}

    app.dependency_overrides[get_llm] = lambda: FakeLLM()
    r = client.post("/api/expand", json={"idea": "cats"})
    assert r.json() == {"positive": "pos-cats", "negative": "neg"}
    r = client.post(
        "/api/refine", json={"positive": "P", "negative": "N", "instruction": "darker"}
    )
    assert r.json() == {"positive": "P", "negative": "N"}
    del app.dependency_overrides[get_llm]


def test_expand_route_502_on_llm_error(client):
    class BrokenLLM:
        async def expand(self, idea: str, guidance=None):
            raise LLMError("model unreachable")

    client.app.dependency_overrides[get_llm] = lambda: BrokenLLM()
    r = client.post("/api/expand", json={"idea": "cats"})
    assert r.status_code == 502
    assert "unreachable" in r.json()["detail"]
    del client.app.dependency_overrides[get_llm]


def test_test_llm_route(client):
    ok_client = LLMClient(
        "http://llm:1/v1",
        "",
        "m",
        transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"data": []})),
    )
    client.app.dependency_overrides[get_llm] = lambda: ok_client
    assert client.post("/api/settings/test-llm").json()["ok"] is True
    # on-screen values: an explicit base_url beats the saved/DI one
    screen = client.post("/api/settings/test-llm", json={"base_url": "http://127.0.0.1:1", "model": "m"}).json()
    assert screen["ok"] is False
    assert screen["detail"]
    del client.app.dependency_overrides[get_llm]

    def refuse(req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=req)

    client.app.dependency_overrides[get_llm] = lambda: LLMClient(
        "http://llm:1/v1", "", "m", transport=httpx.MockTransport(refuse)
    )
    body = client.post("/api/settings/test-llm").json()
    assert body["ok"] is False
