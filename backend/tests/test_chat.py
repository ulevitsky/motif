import json

import httpx
import pytest

from app.deps import get_llm
from app.llm import LLMClient


def sse(events) -> bytes:
    text = ""
    for e in events:
        if isinstance(e, str):
            text += e  # raw SSE text, already framed
        else:
            text += f"data: {json.dumps(e)}\n\n"
    return text.encode()


def stream_llm(events, seen, api_key=""):
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, content=sse(events), headers={"content-type": "text/event-stream"})

    return LLMClient("http://llm:1/v1", api_key, "test-model", transport=httpx.MockTransport(handler))


@pytest.fixture
def llm_override(client):
    def use(llm):
        client.app.dependency_overrides[get_llm] = lambda: llm
    yield use
    client.app.dependency_overrides.pop(get_llm, None)


def test_chat_streams_deltas_then_done(client, llm_override):
    seen = []
    llm_override(stream_llm([
        {"choices": [{"delta": {"role": "assistant"}}]},  # role-only first chunk
        ": keep-alive\n\n",  # comment line carries no text
        {"choices": [{"delta": {"content": "Hello"}}]},
        {"choices": [{"delta": {"content": " world"}}]},
        {"choices": []},  # usage-only chunk
        {"choices": [{"delta": {}, "finish_reason": "stop"}]},  # final chunk
        "data: [DONE]\n\n",
    ], seen))
    r = client.post("/api/chat", json={"messages": [{"role": "user", "content": "hi"}]})
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/event-stream")
    assert r.text == 'data: {"delta": "Hello"}\n\ndata: {"delta": " world"}\n\ndata: [DONE]\n\n'


def test_chat_upstream_request_contract(client, llm_override):
    seen = []
    llm_override(stream_llm([{"choices": [{"delta": {"content": "ok"}}]}, "data: [DONE]\n\n"], seen, api_key="sk-2"))
    messages = [
        {"role": "user", "content": "hi"},
        {"role": "assistant", "content": "hello"},
        {"role": "user", "content": "bye"},
    ]
    client.post("/api/chat", json={"messages": messages})
    req = seen[0]
    assert req.url.path == "/v1/chat/completions"
    assert req.headers.get("authorization") == "Bearer sk-2"
    body = json.loads(req.content)
    assert body["model"] == "test-model"
    assert body["stream"] is True
    assert "response_format" not in body
    assert body["messages"] == messages


def test_chat_upstream_500_yields_error_only(client, llm_override):
    def refuse(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, text="boom")

    llm_override(LLMClient("http://llm:1/v1", "", "test-model", transport=httpx.MockTransport(refuse)))
    r = client.post("/api/chat", json={"messages": [{"role": "user", "content": "hi"}]})
    assert r.status_code == 200
    events = [line for line in r.text.splitlines() if line]
    assert len(events) == 1
    assert events[0].startswith("data: ")
    payload = json.loads(events[0][len("data: "):])
    assert "error" in payload and "500" in payload["error"]
    assert "[DONE]" not in r.text


def test_chat_content_filter_yields_error_event(client, llm_override):
    llm_override(stream_llm([
        {"choices": [{"delta": {"content": "I "}}]},
        {"choices": [{"delta": {}, "finish_reason": "content_filter"}]},
        "data: [DONE]\n\n",
    ], []))
    r = client.post("/api/chat", json={"messages": [{"role": "user", "content": "hi"}]})
    events = [line for line in r.text.splitlines() if line]
    payload = json.loads(events[-1][len("data: "):])
    assert "error" in payload
    assert "[DONE]" not in r.text


def test_chat_not_configured_yields_error_event(client, llm_override):
    llm_override(LLMClient("", "", ""))
    r = client.post("/api/chat", json={"messages": [{"role": "user", "content": "hi"}]})
    events = [line for line in r.text.splitlines() if line]
    assert len(events) == 1
    payload = json.loads(events[0][len("data: "):])
    assert "error" in payload
    assert "[DONE]" not in r.text


@pytest.mark.parametrize("payload", [
    {"messages": []},
    {"messages": [{"role": "system", "content": "hi"}]},
    {"messages": [{"role": "user", "content": "   "}]},
    {"messages": [{"role": "user", "content": "hi"}] * 201},
], ids=["empty", "bad-role", "blank-content", "too-many"])
def test_chat_rejects_invalid_messages(client, payload):
    r = client.post("/api/chat", json=payload)
    assert r.status_code == 422
