import json

import httpx

EXPAND_SYSTEM = (
    "You are an expert at writing image-generation prompts. The user gives a rough idea; "
    "expand it into a detailed positive prompt and a matching negative prompt for a "
    "text-to-image model. Reply with ONLY a JSON object: "
    '{"positive": "<detailed prompt>", "negative": "<what to avoid>"}'
)
REFINE_SYSTEM = (
    "You are an expert at editing image-generation prompts. Apply the user's instruction "
    "to the given positive/negative pair while preserving the subject. Reply with ONLY a "
    'JSON object: {"positive": "<edited prompt>", "negative": "<edited negative>"}'
)


class LLMError(Exception):
    def __init__(self, detail: str):
        super().__init__(detail)
        self.detail = detail


def parse_json_reply(text: str) -> dict:
    start = text.find("{")
    while start != -1:
        depth = 0
        for i in range(start, len(text)):
            if text[i] == "{":
                depth += 1
            elif text[i] == "}":
                depth -= 1
                if depth == 0:
                    try:
                        return json.loads(text[start : i + 1])
                    except ValueError:
                        break
        start = text.find("{", start + 1)
    raise LLMError("LLM reply contained no parseable JSON object")


class LLMClient:
    def __init__(
        self,
        base_url: str,
        api_key: str = "",
        model: str = "",
        transport: httpx.AsyncBaseTransport | None = None,
    ):
        self.base_url = (base_url or "").rstrip("/")
        self.api_key = api_key or ""
        self.model = model or ""
        self._client = httpx.AsyncClient(transport=transport, timeout=120)

    async def _chat(self, system: str, user: str) -> dict:
        if not self.base_url:
            raise LLMError("LLM base URL is not configured (Settings)")
        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        payload = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "response_format": {"type": "json_object"},
        }
        try:
            r = await self._client.post(f"{self.base_url}/chat/completions", json=payload, headers=headers)
        except httpx.HTTPError as e:
            raise LLMError(f"LLM endpoint unreachable: {e}")
        if r.status_code >= 400:
            raise LLMError(f"LLM endpoint returned {r.status_code}: {r.text[:300]}")
        try:
            content = r.json()["choices"][0]["message"]["content"]
        except (ValueError, KeyError, IndexError):
            raise LLMError("LLM reply missing choices[0].message.content")
        result = parse_json_reply(content)
        if "positive" not in result or "negative" not in result:
            raise LLMError('LLM reply JSON lacks "positive"/"negative"')
        return {"positive": str(result["positive"]), "negative": str(result["negative"])}

    async def expand(self, idea: str) -> dict:
        return await self._chat(EXPAND_SYSTEM, idea)

    async def refine(self, positive: str, negative: str, instruction: str) -> dict:
        user = (
            f"Current pair:\nPOSITIVE: {positive}\nNEGATIVE: {negative}\n\n"
            f"Instruction: {instruction}"
        )
        return await self._chat(REFINE_SYSTEM, user)

    async def check_reachable(self) -> None:
        if not self.base_url:
            raise LLMError("LLM base URL is not configured (Settings)")
        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        r = await self._client.get(f"{self.base_url}/models", headers=headers)
        r.raise_for_status()
