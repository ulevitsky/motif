import typing

import httpx


class ComfyError(Exception):
    def __init__(self, detail: str, node_errors: dict | None = None):
        super().__init__(detail)
        self.detail = detail
        self.node_errors = node_errors or {}


class ImageRef(typing.TypedDict):
    node_id: str
    filename: str
    subfolder: str
    type: str


class ComfyClient:
    def __init__(self, base_url: str, transport: httpx.AsyncBaseTransport | None = None):
        self.base = base_url.rstrip("/")
        self._client = httpx.AsyncClient(base_url=self.base, transport=transport, timeout=30)

    @staticmethod
    def _error_detail(body: dict, node_errors: dict) -> str:
        parts = [body.get("error", {}).get("message") or "ComfyUI request failed"]
        for node_id, err in node_errors.items():
            msg = "; ".join(e.get("message", "") for e in err.get("errors", []))
            parts.append(f"node {node_id}: {msg}")
        return " | ".join(parts)

    async def queue_prompt(self, api_json: dict) -> str:
        r = await self._client.post("/prompt", json={"prompt": api_json, "client_id": "motif"})
        if r.status_code >= 400:
            try:
                body = r.json()
            except ValueError:
                body = {"error": {"message": r.text}}
            node_errors = body.get("node_errors") or {}
            raise ComfyError(self._error_detail(body, node_errors), node_errors)
        return r.json()["prompt_id"]

    async def get_history(self, prompt_id: str) -> dict | None:
        r = await self._client.get(f"/history/{prompt_id}")
        r.raise_for_status()
        return r.json().get(prompt_id)

    @staticmethod
    def extract_output_images(history_entry: dict) -> list[ImageRef]:
        refs: list[ImageRef] = []
        for node_id, out in (history_entry.get("outputs") or {}).items():
            for img in out.get("images") or []:
                refs.append(
                    {
                        "node_id": node_id,
                        "filename": img["filename"],
                        "subfolder": img.get("subfolder", ""),
                        "type": img.get("type", "output"),
                    }
                )
        return refs

    async def fetch_image(self, ref: ImageRef) -> bytes:
        r = await self._client.get(
            "/view",
            params={"filename": ref["filename"], "subfolder": ref["subfolder"], "type": ref["type"]},
        )
        r.raise_for_status()
        return r.content

    async def upload_image(self, data: bytes, filename: str, mime: str) -> str:
        r = await self._client.post("/upload/image", files={"image": (filename, data, mime)})
        r.raise_for_status()
        return r.json()["name"]

    async def get_object_info(self, node_class: str | None = None) -> dict:
        path = "/object_info" if node_class is None else f"/object_info/{node_class}"
        r = await self._client.get(path)
        r.raise_for_status()
        return r.json()

    async def in_queue(self, prompt_id: str) -> bool:
        r = await self._client.get("/queue")
        r.raise_for_status()
        body = r.json()
        for section in ("queue_running", "queue_pending"):
            for item in body.get(section) or []:
                if len(item) > 1 and item[1] == prompt_id:
                    return True
        return False
