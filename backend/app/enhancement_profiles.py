from pathlib import Path
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.models import EnhancementProfileVersion

Mode = Literal["refine", "expand", "creative", "validate"]
Target = Literal["positive", "negative", "both"]


class InferenceParameters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    temperature: float | None = Field(default=None, ge=0, le=2, allow_inf_nan=False)
    max_output_tokens: int | None = Field(default=None, ge=1, le=131072)
    top_p: float | None = Field(default=None, gt=0, le=1, allow_inf_nan=False)
    seed: int | None = None


class Profile(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")
    display_name: str = Field(min_length=1, max_length=200, pattern=r"\S")
    description: str
    version: int = Field(ge=1)
    system_prompt: str = Field(min_length=1, pattern=r"\S")
    supported_modes: list[Mode] = Field(min_length=1)
    default_inference_parameters: dict[Mode, InferenceParameters]
    target_image_model_family: str


async def seed_profiles(session: AsyncSession):
    for path in sorted((Path(__file__).parent / "profiles").glob("*.json")):
        profile = Profile.model_validate_json(path.read_text())
        if await session.get(EnhancementProfileVersion, (profile.id, profile.version)) is None:
            session.add(EnhancementProfileVersion(profile_id=profile.id, version=profile.version, document=profile.model_dump()))
    await session.commit()


async def get_profile(session: AsyncSession, profile_id: str, version: int | None = None) -> Profile:
    stmt = select(EnhancementProfileVersion).where(EnhancementProfileVersion.profile_id == profile_id)
    if version is not None:
        stmt = stmt.where(EnhancementProfileVersion.version == version)
    row = await session.scalar(stmt.order_by(EnhancementProfileVersion.version.desc()).limit(1))
    if row is None:
        raise HTTPException(404, "enhancement profile version not found")
    return Profile.model_validate(row.document)


async def store(session: AsyncSession, profile: Profile):
    session.add(EnhancementProfileVersion(profile_id=profile.id, version=profile.version, document=profile.model_dump()))
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise HTTPException(409, "Profile version already exists. Reload before editing.")
    return profile


router = APIRouter(prefix="/api/enhancement/profiles", tags=["enhancement profiles"])


@router.get("")
async def list_profiles(session: AsyncSession = Depends(get_session)):
    rows = (await session.scalars(select(EnhancementProfileVersion).order_by(EnhancementProfileVersion.version))).all()
    return list({row.profile_id: row.document for row in rows}.values())


@router.post("/import")
async def import_profile(body: Profile, session: AsyncSession = Depends(get_session)):
    row = await session.get(EnhancementProfileVersion, (body.id, body.version))
    if row:
        if row.document == body.model_dump():
            return body
        raise HTTPException(409, "This profile version exists with different contents. Duplicate it or use a new version.")
    return await store(session, body)


@router.get("/{profile_id}/versions")
async def profile_versions(profile_id: str, session: AsyncSession = Depends(get_session)):
    rows = (await session.scalars(select(EnhancementProfileVersion).where(
        EnhancementProfileVersion.profile_id == profile_id).order_by(EnhancementProfileVersion.version.desc()))).all()
    return [row.document for row in rows]


@router.get("/{profile_id}/export")
async def export_profile(profile_id: str, version: int | None = None, session: AsyncSession = Depends(get_session)):
    return await get_profile(session, profile_id, version)


@router.put("/{profile_id}")
async def edit_profile(profile_id: str, body: Profile, session: AsyncSession = Depends(get_session)):
    latest = await get_profile(session, profile_id)
    if body.id != profile_id or body.version != latest.version:
        raise HTTPException(409, "Profile changed. Reload the latest version before saving.")
    return await store(session, body.model_copy(update={"version": latest.version + 1}))


@router.post("/{profile_id}/duplicate")
async def duplicate_profile(profile_id: str, version: int | None = None, session: AsyncSession = Depends(get_session)):
    original = await get_profile(session, profile_id, version)
    duplicate = original.model_copy(update={"id": str(uuid4()), "version": 1, "display_name": original.display_name[:195] + " copy"})
    return await store(session, duplicate)
