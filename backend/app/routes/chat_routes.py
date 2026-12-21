import json

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator

from app.deps import get_llm
from app.llm import LLMClient, LLMError

router = APIRouter(tags=["chat"])


class ChatMessage(BaseModel):
    role: str
    content: str

    @field_validator("role")
    @classmethod
    def known_role(cls, value):
        if value not in ("user", "assistant"):
            raise ValueError("role must be 'user' or 'assistant'")
        return value

    @field_validator("content")
    @classmethod
    def not_blank(cls, value):
        if not value.strip():
            raise ValueError("content must not be blank")
        return value


class ChatIn(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=200)


@router.post("/api/chat")
async def chat(body: ChatIn, llm: LLMClient = Depends(get_llm)):
    messages = [m.model_dump() for m in body.messages]

    async def events():
        try:
            async for piece in llm.chat(messages):
                yield f"data: {json.dumps({'delta': piece})}\n\n"
            yield "data: [DONE]\n\n"
        except LLMError as e:
            # the stream has started, failures can only surface as events now
            yield f"data: {json.dumps({'error': e.detail})}\n\n"

    return StreamingResponse(events(), media_type="text/event-stream")
