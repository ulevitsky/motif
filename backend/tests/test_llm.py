import json

import httpx
import pytest

from app.llm import LLMClient, LLMError, parse_json_reply


def handler_factory(reply_content: str, seen: list):
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.method == "POST" and request.url.path == "/v1/chat/completions":
            return httpx.Response(
                200, json={"choices": [{"message": {"content": reply_content}}]}
            )
        return httpx.Response(500, text="boom")

    return handler


def make_client(reply: str, seen: list, api_key: str = "sk-1") -> LLMClient:
    return LLMClient(
        "http://llm:1/v1",
        api_key,
        "test-model",
        transport=httpx.MockTransport(handler_factory(reply, seen)),
    )


async def test_expand_returns_pair_and_sends_contract():
    seen: list[httpx.Request] = []
    c = make_client('{"positive": "A cozy prompt", "negative": "blurry"}', seen)
    assert await c.expand("a cozy ramen shop") == {
        "positive": "A cozy prompt",
        "negative": "blurry",
    }
    req = seen[0]
    assert req.url.path == "/v1/chat/completions"
    assert req.headers.get("authorization") == "Bearer sk-1"
    body = json.loads(req.content)
    assert body["model"] == "test-model"
    assert body["response_format"] == {"type": "json_object"}
    assert "ramen" in body["messages"][1]["content"]


async def test_no_auth_header_without_key():
    seen: list[httpx.Request] = []
    c = make_client('{"positive": "A", "negative": "B"}', seen, api_key="")
    await c.expand("idea")
    assert "authorization" not in seen[0].headers


async def test_refine_includes_pair_and_instruction():
    seen: list[httpx.Request] = []
    c = make_client('{"positive": "P2", "negative": "N2"}', seen)
    out = await c.refine("P1", "N1", "make it moodier")
    assert out == {"positive": "P2", "negative": "N2"}
    user = json.loads(seen[0].content)["messages"][1]["content"]
    assert "make it moodier" in user and "N1" in user


def test_parse_json_reply_prose_wrapped():
    text = 'Sure! {"positive": "a", "negative": "b"} hope that helps'
    assert parse_json_reply(text) == {"positive": "a", "negative": "b"}


def test_parse_json_reply_garbage_raises():
    with pytest.raises(LLMError):
        parse_json_reply("no json here at all")


async def test_http_error_raises_llm_error():
    c = make_client("unused", [], api_key="")  # transport 500s on chat path
    with pytest.raises(LLMError):
        await c.expand("idea")


async def test_missing_keys_raises_llm_error():
    seen: list[httpx.Request] = []
    c = make_client('{"foo": "bar"}', seen)
    with pytest.raises(LLMError):
        await c.expand("idea")
