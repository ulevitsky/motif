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
    assert body["current"] == {"version_no": 1, "positive": "P1", "negative": "N1"}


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


def test_expand_route_uses_llm_dependency(client):
    app = client.app

    class FakeLLM:
        async def expand(self, idea: str):
            return {"positive": f"pos-{idea}", "negative": "neg"}

        async def refine(self, positive, negative, instruction):  # pragma: no cover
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
        async def expand(self, idea: str):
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
    del client.app.dependency_overrides[get_llm]

    def refuse(req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=req)

    client.app.dependency_overrides[get_llm] = lambda: LLMClient(
        "http://llm:1/v1", "", "m", transport=httpx.MockTransport(refuse)
    )
    body = client.post("/api/settings/test-llm").json()
    assert body["ok"] is False
