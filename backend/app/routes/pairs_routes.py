from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.deps import get_llm
from app.image_models import guidance
from app.llm import LLMClient, LLMError
from app.pairs_svc import add_version, create_pair, get_pair, list_pairs

router = APIRouter(tags=["pairs"])

ORIGINS = {"manual", "llm_expand", "llm_refine", "llm_enhance"}


class PairIn(BaseModel):
    title: str = ""
    positive: str
    negative: str
    origin: str = "manual"
    enhancement_metadata: dict | None = None


class VersionIn(BaseModel):
    positive: str
    negative: str
    note: str = ""
    origin: str = "manual"
    enhancement_metadata: dict | None = None


class ModelContext(BaseModel):
    model_id: int | None = None
    template_id: int | None = None


class IdeaIn(ModelContext):
    idea: str


class RefineIn(ModelContext):
    positive: str
    negative: str
    instruction: str


@router.get("/api/pairs")
async def read_pairs(session: AsyncSession = Depends(get_session)):
    return await list_pairs(session)


@router.post("/api/pairs")
async def make_pair(body: PairIn, session: AsyncSession = Depends(get_session)):
    if body.origin not in ORIGINS:
        raise HTTPException(status_code=422, detail=f"origin must be one of {sorted(ORIGINS)}")
    return await create_pair(session, body.title or "Untitled", body.positive, body.negative, body.origin, body.enhancement_metadata)


@router.get("/api/pairs/{pair_id}")
async def read_pair(pair_id: int, session: AsyncSession = Depends(get_session)):
    pair = await get_pair(session, pair_id)
    if pair is None:
        raise HTTPException(status_code=404, detail="pair not found")
    return pair


@router.post("/api/pairs/{pair_id}/versions")
async def add_pair_version(pair_id: int, body: VersionIn, session: AsyncSession = Depends(get_session)):
    if body.origin not in ORIGINS:
        raise HTTPException(422, "unknown prompt origin")
    pair = await add_version(session, pair_id, body.positive, body.negative, body.note, body.origin, body.enhancement_metadata)
    if pair is None:
        raise HTTPException(status_code=404, detail="pair not found")
    return pair


@router.post("/api/expand")
async def expand(body: IdeaIn, llm: LLMClient = Depends(get_llm), session: AsyncSession = Depends(get_session)):
    try:
        return await llm.expand(body.idea, await guidance(session, body.model_id, body.template_id))
    except LLMError as e:
        raise HTTPException(status_code=502, detail=e.detail)


@router.post("/api/refine")
async def refine(body: RefineIn, llm: LLMClient = Depends(get_llm), session: AsyncSession = Depends(get_session)):
    try:
        return await llm.refine(body.positive, body.negative, body.instruction,
                                await guidance(session, body.model_id, body.template_id))
    except LLMError as e:
        raise HTTPException(status_code=502, detail=e.detail)
