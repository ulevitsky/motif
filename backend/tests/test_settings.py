from fastapi.testclient import TestClient

from app.main import create_app


def test_env_seeded_on_fresh_db(data_dir, monkeypatch):
    monkeypatch.setenv("MOTIF_COMFYUI_URL", "http://comfy-host:8188")
    monkeypatch.setenv("MOTIF_LLM_MODEL", "llama3.2")
    with TestClient(create_app()) as c:
        body = c.get("/api/settings").json()
    assert body["comfyui_url"] == "http://comfy-host:8188"
    assert body["llm"]["model"] == "llama3.2"
    assert body["llm"]["api_key_set"] is False


def test_put_then_get_roundtrip_and_mask(client):
    r = client.put(
        "/api/settings",
        json={
            "comfyui_url": "http://comfy:1",
            "llm": {"base_url": "http://v:1/v1", "api_key": "sk-secret", "model": "m1"},
        },
    )
    assert r.status_code == 200
    body = client.get("/api/settings").json()
    assert body["comfyui_url"] == "http://comfy:1"
    assert body["llm"] == {"base_url": "http://v:1/v1", "model": "m1", "api_key_set": True}
    assert "api_key" not in body["llm"]


def test_missing_keys_keep_current_values(client):
    client.put("/api/settings", json={"llm": {"api_key": "sk-a", "model": "m1"}})
    client.put("/api/settings", json={"llm": {"model": "m2"}})
    body = client.get("/api/settings").json()
    assert body["llm"]["api_key_set"] is True
    assert body["llm"]["model"] == "m2"


def test_db_wins_over_env_on_second_boot(data_dir, monkeypatch):
    with TestClient(create_app()) as c:
        c.put("/api/settings", json={"comfyui_url": "http://kept:1"})
    monkeypatch.setenv("MOTIF_COMFYUI_URL", "http://env:2")
    with TestClient(create_app()) as c:
        body = c.get("/api/settings").json()
    assert body["comfyui_url"] == "http://kept:1"
