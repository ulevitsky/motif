from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.deps import get_llm
from app.enhancement_profiles import InferenceParameters, Mode, Target, get_profile, Profile
from app.enhancement_providers import get_provider
from app.image_models import guidance
from app.llm import LLMClient, LLMError


class EnhanceInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    positive_prompt: str
    negative_prompt: str
    profile_id: str = "qwen-image"
    profile_version: int | None = Field(default=None, ge=1)
    provider_id: str = "default"
    model: str | None = None
    mode: Mode = "refine"
    target: Target = "both"
    locked_positive_fragments: list[str] = Field(default_factory=list)
    locked_negative_fragments: list[str] = Field(default_factory=list)
    additional_instructions: str = ""
    output_language: str = "English"
    inference_parameters: InferenceParameters = Field(default_factory=InferenceParameters)
    template_id: int | None = None
    image_model_id: int | None = None

    @field_validator("locked_positive_fragments", "locked_negative_fragments")
    @classmethod
    def nonempty_locks(cls, value):
        if any(not fragment for fragment in value):
            raise ValueError("Locked fragments must not be empty")
        return value


class EnhancementResult(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    positive_prompt: str
    negative_prompt: str
    changes: list[str]
    ambiguities: list[str]
    contradictions: list[str]
    suggestions: list[str]
    recommended_aspect_ratio: str | None = Field(pattern=r"^[1-9]\d*:[1-9]\d*$")


def enforce_constraints(request: EnhanceInput, result: EnhancementResult) -> EnhancementResult:
    result = result.model_copy(deep=True)
    for side in ("positive", "negative"):
        key = f"{side}_prompt"
        original = getattr(request, key)
        if request.mode == "validate" or request.target not in (side, "both"):
            setattr(result, key, original)
        output = getattr(result, key)
        if original.strip() and not output.strip():
            raise LLMError(f"Enhancement unexpectedly removed the {side} prompt")
        for fragment in getattr(request, f"locked_{side}_fragments"):
            if fragment not in original:
                raise ValueError(f"Locked {side} fragment is absent from the original prompt: {fragment}")
            if output.count(fragment) < original.count(fragment):
                raise LLMError(f"Enhancement changed a locked {side} fragment; result rejected")
    if request.mode == "validate":
        result.changes = []
    return result


class EnhancementReview(BaseModel):
    request: EnhanceInput
    result: EnhancementResult
    profile: Profile
    provider: dict
    inference_parameters: dict
    input_payload: dict
    llm_request: dict | None = None
    timestamp: str


class AcceptInput(BaseModel):
    review: EnhancementReview
    accept_positive: bool = False
    accept_negative: bool = False
    edited_positive: str | None = None
    edited_negative: str | None = None


def accept_result(body: AcceptInput) -> dict:
    review = body.review
    result = review.result.model_copy(deep=True)
    for side in ("positive", "negative"):
        edit = getattr(body, f"edited_{side}")
        if getattr(body, f"accept_{side}") and edit is not None:
            setattr(result, f"{side}_prompt", edit)
    result = enforce_constraints(review.request, result)
    selected = {f"{side}_prompt": getattr(result if getattr(body, f"accept_{side}") else review.request,
                                           f"{side}_prompt") for side in ("positive", "negative")}
    return {**selected, "enhancement_metadata": {
        **review.model_dump(), "accepted_positive": body.accept_positive,
        "accepted_negative": body.accept_negative, "accepted_prompts": selected,
    }}


router = APIRouter(prefix="/api/enhancement", tags=["enhancement"])


@router.post("/run")
async def enhance(body: EnhanceInput, session: AsyncSession = Depends(get_session),
                  default_llm: LLMClient = Depends(get_llm)):
    profile = await get_profile(session, body.profile_id, body.profile_version)
    if body.mode not in profile.supported_modes:
        raise HTTPException(422, "This profile does not support the selected enhancement mode")
    for side in ("positive", "negative"):
        if any(fragment not in getattr(body, f"{side}_prompt") for fragment in getattr(body, f"locked_{side}_fragments")):
            raise HTTPException(422, f"Locked {side} fragments must occur in the original prompt")
    provider = await get_provider(session, body.provider_id)
    requested_model = body.model or provider.model
    parameters = profile.default_inference_parameters.get(body.mode, InferenceParameters()).model_dump(exclude_none=True)
    parameters.update(body.inference_parameters.model_dump(exclude_none=True))
    # Capability filtering respects providers that reject temperature or use a different token field.
    parameters = {key: value for key, value in parameters.items() if key in provider.supported_parameters}
    wire_parameters = {provider.token_parameter if key == "max_output_tokens" else key: value
                       for key, value in parameters.items()}
    payload = body.model_dump(exclude={"profile_id", "profile_version", "provider_id", "model", "inference_parameters", "template_id", "image_model_id"})
    payload["enhancement_configuration"] = {"profile_id": profile.id, "profile_version": profile.version,
                                            "inference_parameters": parameters}
    model_guidance = await guidance(session, body.image_model_id, body.template_id)
    if model_guidance:
        payload["target_image_model_guidance"] = model_guidance
    llm = default_llm if body.provider_id == "default" and requested_model == provider.model else LLMClient(
        provider.base_url, provider.api_key or "", requested_model)
    try:
        raw = await llm.complete_json(profile.system_prompt, payload, parameters=wire_parameters,
                                      response_format=provider.response_format, schema=EnhancementResult.model_json_schema())
        result = enforce_constraints(body, EnhancementResult.model_validate(raw))
    except (LLMError, ValidationError) as exc:
        detail = exc.detail if isinstance(exc, LLMError) else "Invalid enhancement response; original prompts are unchanged"
        raise HTTPException(502, detail) from exc
    finally:
        if llm is not default_llm:
            await llm._client.aclose()
    return EnhancementReview(request=body, result=result, profile=profile,
                             provider={"id": body.provider_id, "name": provider.name, "base_url": provider.base_url,
                                       "model": requested_model, "response_format": provider.response_format,
                                       "wire_parameters": wire_parameters},
                             inference_parameters=parameters, input_payload=payload, llm_request=llm.last_request,
                             timestamp=datetime.now(timezone.utc).isoformat())


@router.post("/accept")
async def accept(body: AcceptInput):
    try:
        return accept_result(body)
    except (LLMError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc
