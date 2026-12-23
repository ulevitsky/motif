import os
from typing import Literal, TypedDict

import httpx


class LLMStatus(TypedDict):
    state: Literal["gpu", "cpu", "offline", "unknown"]
    detail: str


# Atomic's public model list and session API use different names for these engines.
_ATOMIC_PROVIDERS = {
    "llama.cpp": "llamacpp",
    "llama.cpp-upstream": "llamacpp-upstream",
    "prism-llama.cpp": "atomic-prism",
}


def _rows(doc: object, key: str) -> list[dict] | None:
    rows = doc.get(key) if isinstance(doc, dict) else None
    if not isinstance(rows, list):
        return None
    return [row for row in rows if isinstance(row, dict)]


def _runtime_status(runtime: object) -> LLMStatus:
    if isinstance(runtime, dict):
        layers = runtime.get("gpu_layers_offloaded")
        device = str(runtime.get("primary_device") or "").strip().upper()
        # A loaded CUDA backend can still be running the model entirely on CPU.
        if type(layers) is int and layers == 0:
            return {"state": "cpu", "detail": "Atomic reports zero model layers offloaded to GPU."}
        if (type(layers) is int and layers > 0) or device.startswith(
            ("CUDA", "VULKAN", "METAL", "GPU", "HIP", "ROCM", "WEBGPU")
        ):
            return {"state": "gpu", "detail": "Atomic reports GPU acceleration for the loaded model."}
        if device == "CPU" or device.startswith("CPU_"):
            return {"state": "cpu", "detail": "Atomic reports CPU inference for the loaded model."}
    return {"state": "unknown", "detail": "The model is online. Atomic did not report its device."}


async def get_llm_status(llm: dict) -> LLMStatus:
    base_url = llm.get("base_url", "").strip().rstrip("/")
    model = llm.get("model", "").strip()
    if not base_url or not model:
        return {"state": "offline", "detail": "Configure an LLM endpoint and model in Settings."}

    key = llm.get("api_key")
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    async with httpx.AsyncClient(timeout=3.0) as client:
        try:
            response = await client.get(f"{base_url}/models", headers=headers)
            response.raise_for_status()
            models = _rows(response.json(), "data")
        except (httpx.HTTPError, httpx.InvalidURL, ValueError):
            return {"state": "offline", "detail": "Motif cannot reach the configured LLM model list."}
        if models is None:
            return {"state": "offline", "detail": "The LLM endpoint did not return a model list."}
        advertised = next((row for row in models if row.get("id") == model), None)
        if advertised is None:
            return {"state": "offline", "detail": "The configured model is not available on the LLM server."}

        sessions_url = os.getenv("MOTIF_ATOMIC_SESSIONS_URL", "").strip()
        owner = advertised.get("owned_by")
        if owner == "remote":
            return {"state": "unknown", "detail": "The model is online through a remote provider."}
        if not sessions_url:
            return {"state": "unknown", "detail": "The model is online. Configure the Atomic sessions URL to see its device."}

        token = os.getenv("MOTIF_ATOMIC_SESSIONS_TOKEN", "").strip()
        session_headers = {"Authorization": f"Bearer {token}"} if token else {}
        try:
            response = await client.get(sessions_url, headers=session_headers)
            response.raise_for_status()
            sessions = _rows(response.json(), "sessions")
        except (httpx.HTTPError, httpx.InvalidURL, ValueError):
            sessions = None

    if sessions is None:
        return {"state": "unknown", "detail": "The model is online. Atomic session data is unavailable."}
    provider = _ATOMIC_PROVIDERS.get(owner, owner) if isinstance(owner, str) else None
    matches = [
        row for row in sessions
        if row.get("model_id") == model and (not provider or row.get("provider") == provider)
    ]
    return _runtime_status(matches[0].get("runtime_device") if len(matches) == 1 else None)
