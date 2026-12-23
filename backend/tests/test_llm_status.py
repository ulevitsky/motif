import httpx
import pytest

from app.llm_status import get_llm_status


@pytest.fixture
def atomic_stub(monkeypatch):
    client_type = httpx.AsyncClient

    def use(handler):
        def make_client(**kwargs):
            return client_type(transport=httpx.MockTransport(handler), **kwargs)
        monkeypatch.setattr(httpx, "AsyncClient", make_client)

    monkeypatch.delenv("MOTIF_ATOMIC_SESSIONS_URL", raising=False)
    monkeypatch.delenv("MOTIF_ATOMIC_SESSIONS_TOKEN", raising=False)
    return use


@pytest.mark.parametrize(("runtime", "expected"), [
    ({"primary_device": "CUDA0", "gpu_layers_offloaded": 12}, "gpu"),
    ({"primary_device": "CUDA0", "gpu_layers_offloaded": 0}, "cpu"),
    ({"primary_device": "CPU"}, "cpu"),
    ({}, "unknown"),
])
def test_status_uses_selected_atomic_session(client, atomic_stub, monkeypatch, runtime, expected):
    monkeypatch.setenv("MOTIF_ATOMIC_SESSIONS_URL", "http://atomic-admin/api/core/sessions")
    monkeypatch.setenv("MOTIF_ATOMIC_SESSIONS_TOKEN", "admin-test-token")
    assert client.put("/api/settings", json={"llm": {
        "base_url": "http://atomic/v1",
        "api_key": "inference-test-token",
        "model": "model-a",
    }}).is_success

    def handler(request):
        if request.url.host == "atomic":
            assert request.url.path == "/v1/models"
            assert request.headers["authorization"] == "Bearer inference-test-token"
            return httpx.Response(200, json={"data": [{"id": "model-a", "owned_by": "llama.cpp"}]})

        assert request.url.path == "/api/core/sessions"
        assert request.headers["authorization"] == "Bearer admin-test-token"
        return httpx.Response(200, json={"sessions": [
            {"model_id": "model-a", "provider": "llamacpp-upstream", "runtime_device": {"primary_device": "Metal"}},
            {"model_id": "model-a", "provider": "llamacpp", "runtime_device": runtime, "api_key": "session-secret"},
        ]})

    atomic_stub(handler)
    response = client.get("/api/settings/llm-status")
    assert response.is_success
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["state"] == expected
    assert set(response.json()) == {"state", "detail"}


@pytest.mark.parametrize(("http_status", "models", "expected"), [
    (503, [], "offline"),
    (200, [{"id": "another-model"}], "offline"),
    (200, [{"id": "model-a"}], "unknown"),
])
async def test_status_without_atomic_telemetry(atomic_stub, http_status, models, expected):
    atomic_stub(lambda request: httpx.Response(http_status, json={"data": models}))
    result = await get_llm_status({"base_url": "http://atomic/v1", "model": "model-a"})
    assert result["state"] == expected
