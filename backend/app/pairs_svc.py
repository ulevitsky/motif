from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import PairVersion, PromptPair, VariantEnhancement


async def version_out(session: AsyncSession, v: PairVersion) -> dict:
    metadata = await session.get(VariantEnhancement, v.id)
    return {
        "enhancement_metadata": metadata.metadata_json if metadata else None,
        "version_id": v.id,
        "version_no": v.version_no,
        "positive": v.positive,
        "negative": v.negative,
        "origin": v.origin,
        "note": v.note,
        "created_at": v.created_at.isoformat(),
    }


async def list_pairs(session: AsyncSession) -> list[dict]:
    rows = (await session.execute(select(PromptPair).order_by(PromptPair.id))).scalars().all()
    out = []
    for pair in rows:
        newest = (
            await session.execute(
                select(PairVersion)
                .where(PairVersion.pair_id == pair.id)
                .order_by(PairVersion.version_no.desc())
                .limit(1)
            )
        ).scalar_one()
        out.append(
            {
                "id": pair.id,
                "title": pair.title,
                "created_at": pair.created_at.isoformat(),
                "current": {
                    "version_no": newest.version_no,
                    "version_id": newest.id,
                    "positive": newest.positive,
                    "negative": newest.negative,
                },
            }
        )
    return out


async def create_pair(session: AsyncSession, title: str, positive: str, negative: str, origin: str, enhancement_metadata: dict | None = None) -> dict:
    pair = PromptPair(title=title)
    session.add(pair)
    await session.flush()
    version = PairVersion(
        pair_id=pair.id, version_no=1, positive=positive, negative=negative, origin=origin, note=""
    )
    session.add(version)
    await session.flush()
    if enhancement_metadata is not None:
        session.add(VariantEnhancement(version_id=version.id, metadata_json=enhancement_metadata))
    await session.commit()
    return await get_pair(session, pair.id)


async def get_pair(session: AsyncSession, pair_id: int) -> dict | None:
    pair = await session.get(PromptPair, pair_id)
    if pair is None:
        return None
    versions = (
        await session.execute(
            select(PairVersion)
            .where(PairVersion.pair_id == pair_id)
            .order_by(PairVersion.version_no)
        )
    ).scalars().all()
    if not versions:
        return None
    newest = versions[-1]
    return {
        "id": pair.id,
        "title": pair.title,
        "versions": [await version_out(session, v) for v in versions],
        "current": {
            "version_no": newest.version_no,
            "version_id": newest.id,
            "positive": newest.positive,
            "negative": newest.negative,
        },
    }


async def add_version(
    session: AsyncSession, pair_id: int, positive: str, negative: str, note: str, origin: str, enhancement_metadata: dict | None = None
) -> dict | None:
    pair = await session.get(PromptPair, pair_id)
    if pair is None:
        return None
    newest = (
        await session.execute(
            select(PairVersion)
            .where(PairVersion.pair_id == pair_id)
            .order_by(PairVersion.version_no.desc())
            .limit(1)
        )
    ).scalar_one()
    version = PairVersion(
        pair_id=pair_id, version_no=newest.version_no + 1,
        positive=positive, negative=negative, origin=origin, note=note,
    )
    session.add(version)
    await session.flush()
    if enhancement_metadata is not None:
        session.add(VariantEnhancement(version_id=version.id, metadata_json=enhancement_metadata))
    await session.commit()
    return await get_pair(session, pair_id)
