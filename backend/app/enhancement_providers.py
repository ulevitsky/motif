from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.settings_svc import get_doc


class ProviderConfig(BaseModel):
    name: str = "OpenAI-compatible endpoint"
    base_url: str = ""
    model: str = ""
    api_key: str | None = None
    response_format: Literal["json_schema", "json_object", "none"] = "json_object"
    supported_parameters: list[Literal["temperature", "max_output_tokens", "top_p", "seed"]] = Field(
        default_factory=lambda: ["temperature", "max_output_tokens"])
    token_parameter: Literal["max_tokens", "max_completion_tokens"] = "max_tokens"


def provider_configs(doc: dict) -> dict:
    return {"default": doc["llm"], **doc.get("llm_providers", {})}


async def get_provider(session: AsyncSession, provider_id: str) -> ProviderConfig:
    raw = provider_configs(await get_doc(session)).get(provider_id)
    if raw is None:
        raise HTTPException(404, "LLM provider not found")
    return ProviderConfig.model_validate(raw)


router = APIRouter(prefix="/api/enhancement/providers", tags=["enhancement"])


@router.get("")
async def list_providers(session: AsyncSession = Depends(get_session)):
    return [dict(id=key, **ProviderConfig.model_validate(value).model_dump(exclude={"api_key"}))
            for key, value in provider_configs(await get_doc(session)).items()]
