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
        self.last_request: dict | None = None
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

    async def complete_json(self, system: str, user: dict, *, parameters: dict,
                            response_format: str, schema: dict) -> dict:
        """Provider-neutral JSON completion using the existing configured endpoint."""
        if not self.base_url or not self.model:
            raise LLMError("Configure an LLM base URL and model in Settings")
        payload = {"model": self.model, "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": json.dumps(user, ensure_ascii=False)},
        ], **parameters}
        if response_format == "json_schema":
            payload["response_format"] = {"type": "json_schema", "json_schema": {
                "name": "prompt_enhancement", "strict": True, "schema": schema}}
        elif response_format == "json_object":
            payload["response_format"] = {"type": "json_object"}
        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        self.last_request = payload
        try:
            response = await self._client.post(f"{self.base_url}/chat/completions", json=payload, headers=headers)
            if response.status_code >= 400:
                raise LLMError(f"LLM provider returned HTTP {response.status_code}; original prompts are unchanged")
            choice = response.json()["choices"][0]
            message = choice["message"]
            if message.get("refusal") or choice.get("finish_reason") == "content_filter":
                raise LLMError("The LLM refused this request; original prompts are unchanged")
            if choice.get("finish_reason") not in (None, "stop"):
                raise LLMError("The LLM response was truncated or incomplete; try a larger output limit")
            content = message["content"]
            if not isinstance(content, str):
                raise LLMError("The LLM returned no textual JSON result")
            result = json.loads(content)
            if not isinstance(result, dict):
                raise LLMError("The LLM result must be a JSON object")
            return result
        except httpx.TimeoutException as exc:
            raise LLMError("The LLM request timed out; original prompts are unchanged") from exc
        except httpx.HTTPError as exc:
            raise LLMError("The LLM provider is unreachable; original prompts are unchanged") from exc
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise LLMError("The LLM returned malformed or incomplete JSON; original prompts are unchanged") from exc

    async def chat(self, messages: list[dict]):
        """Stream the model's reply to the chat endpoint as text pieces."""
        if not self.base_url or not self.model:
            raise LLMError("Configure an LLM base URL and model in Settings")
        payload = {"model": self.model, "messages": messages, "stream": True}
        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        try:
            async with self._client.stream(
                "POST", f"{self.base_url}/chat/completions", json=payload, headers=headers
            ) as response:
                if response.status_code >= 400:
                    await response.aread()
                    raise LLMError(f"LLM endpoint returned {response.status_code}: {response.text[:300]}")
                any_text = False
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue  # comment/keep-alive lines carry no text
                    data = line[len("data:"):].strip()
                    if data == "[DONE]":
                        break
                    try:
                        event = json.loads(data)
                    except ValueError:
                        continue  # not a chat chunk (bad JSON) — keep reading
                    if not isinstance(event, dict):
                        continue
                    # usage-only chunks arrive with an empty choices list
                    choice = (event.get("choices") or [None])[0]
                    if not isinstance(choice, dict):
                        continue
                    delta = choice.get("delta") or {}
                    if choice.get("finish_reason") == "content_filter" or delta.get("refusal"):
                        raise LLMError("The LLM refused this request")
                    if delta.get("content"):
                        any_text = True
                        yield delta["content"]
                if not any_text:
                    raise LLMError("The LLM stream ended without any text")
        except httpx.TimeoutException as exc:
            raise LLMError("The LLM request timed out") from exc
        except httpx.HTTPError as exc:
            raise LLMError("The LLM provider is unreachable") from exc

    @staticmethod
    def _system(base: str, guidance: dict | None) -> str:
        if guidance is None:
            return base
        return (base + "\nTarget image model guidance (format the prompts accordingly; "
                "keep the required JSON response):\n" + json.dumps(guidance, ensure_ascii=False))

    async def expand(self, idea: str, guidance: dict | None = None) -> dict:
        return await self._chat(self._system(EXPAND_SYSTEM, guidance), idea)

    async def refine(self, positive: str, negative: str, instruction: str, guidance: dict | None = None) -> dict:
        user = (
            f"Current pair:\nPOSITIVE: {positive}\nNEGATIVE: {negative}\n\n"
            f"Instruction: {instruction}"
        )
        return await self._chat(self._system(REFINE_SYSTEM, guidance), user)

    async def check_reachable(self) -> None:
        if not self.base_url:
            raise LLMError("LLM base URL is not configured (Settings)")
        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        r = await self._client.get(f"{self.base_url}/models", headers=headers)
        r.raise_for_status()
