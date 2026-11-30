import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.deps import get_comfy, get_llm
from app.llm import LLMClient, EXPAND_SYSTEM, REFINE_SYSTEM
from app.main import create_app
from test_templates import TXT2IMG, comfy_broken


def test_only_qwen_seeded_and_edits_survive_restart(client):
    models = client.get("/api/models").json()
    assert [m["name"] for m in models] == ["Qwen Image 2.1"]
    model = models[0]
    model["positive_instructions"] = "My checkpoint prefers short descriptions"
    assert client.put(f'/api/models/{model["id"]}', json=model).status_code == 200
    with TestClient(create_app()) as restarted:
        assert restarted.get("/api/models").json() == [model]


def test_custom_models_and_optional_assignment(client):
    client.app.dependency_overrides[get_comfy] = comfy_broken
    model = client.post("/api/models", json={"name": "Custom checkpoint", "positive_instructions": "Use prose"}).json()
    tid = client.post("/api/templates", json={"name": "Custom workflow", "api_json": TXT2IMG, "model_id": model["id"]}).json()["id"]
    assert client.get(f"/api/templates/{tid}").json()["model_id"] == model["id"]
    assert client.get("/api/templates").json()[0]["model_id"] == model["id"]
    slots = client.get(f"/api/templates/{tid}").json()["slot_map"]
    assert client.put(f"/api/templates/{tid}/slots", json=slots).json()["model_id"] == model["id"]
    assert client.put(f"/api/templates/{tid}/slots", json={**slots, "model_id": None}).json()["model_id"] is None
    assert client.put(f"/api/templates/{tid}/slots", json={**slots, "model_id": model["id"]}).json()["model_id"] == model["id"]
    assert client.put(f"/api/templates/{tid}/model", json={"model_id": 9999}).status_code == 404
    assert client.get(f"/api/templates/{tid}").json()["model_id"] == model["id"]
    assert client.put(f"/api/templates/{tid}/model", json={"model_id": None}).json()["model_id"] is None
    assert client.post("/api/models", json={"name": "  "}).status_code == 422
    # Assignment rows must not prevent deleting a workflow.
    client.put(f"/api/templates/{tid}/model", json={"model_id": model["id"]})
    assert client.delete(f"/api/templates/{tid}").status_code == 204


@pytest.mark.parametrize("endpoint,body,base", [
    ("expand", {"idea": "a garden"}, EXPAND_SYSTEM),
    ("refine", {"positive": "garden", "negative": "", "instruction": "at dusk"}, REFINE_SYSTEM),
])
def test_guidance_reaches_llm_and_generic_is_unchanged(client, endpoint, body, base):
    seen = []

    def handler(request):
        seen.append(json.loads(request.content))
        return httpx.Response(200, json={"choices": [{"message": {"content": '{"positive":"garden","negative":""}'}}]})

    client.app.dependency_overrides[get_llm] = lambda: LLMClient("http://llm/v1", model="enhancer", transport=httpx.MockTransport(handler))
    client.app.dependency_overrides[get_comfy] = comfy_broken
    model = client.get("/api/models").json()[0]
    tid = client.post("/api/templates", json={"name": "Qwen workflow", "api_json": TXT2IMG, "model_id": model["id"]}).json()["id"]
    assert client.post(f"/api/{endpoint}", json={**body, "template_id": tid}).status_code == 200
    system = seen[-1]["messages"][0]["content"]
    assert model["name"] in system
    assert model["positive_instructions"] in system
    assert model["negative_instructions"] in system
    assert seen[-1]["model"] == "enhancer"
    model["negative_instructions"] = "Updated exclusions"
    client.put(f'/api/models/{model["id"]}', json=model)
    assert client.post(f"/api/{endpoint}", json={**body, "model_id": model["id"]}).status_code == 200
    assert "Updated exclusions" in seen[-1]["messages"][0]["content"]
    assert client.post(f"/api/{endpoint}", json=body).status_code == 200
    assert seen[-1]["messages"][0]["content"] == base
    count = len(seen)
    assert client.post(f"/api/{endpoint}", json={**body, "model_id": 9999}).status_code == 404
    assert client.post(f"/api/{endpoint}", json={**body, "template_id": 9999}).status_code == 404
    assert len(seen) == count
