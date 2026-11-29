import os

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Setting

DEFAULTS = {"comfyui_url": "", "llm": {"base_url": "", "api_key": "", "model": ""}}

ENV_KEYS = {
    "MOTIF_COMFYUI_URL": ("comfyui_url",),
    "MOTIF_LLM_BASE_URL": ("llm", "base_url"),
    "MOTIF_LLM_API_KEY": ("llm", "api_key"),
    "MOTIF_LLM_MODEL": ("llm", "model"),
}


def env_seed() -> dict:
    doc = {"comfyui_url": "", "llm": dict(DEFAULTS["llm"])}
    for env, path in ENV_KEYS.items():
        val = os.environ.get(env)
        if val is not None:
            target = doc
            for key in path[:-1]:
                target = target[key]
            target[path[-1]] = val
    return doc


async def get_doc(session: AsyncSession) -> dict:
    row = await session.get(Setting, 1)
    if row is None:
        doc = env_seed()
        session.add(Setting(id=1, doc=doc))
        await session.commit()
        return doc
    return row.doc


async def save_settings(session: AsyncSession, patch: dict) -> dict:
    doc = await get_doc(session)
    if patch.get("comfyui_url") is not None:
        doc["comfyui_url"] = patch["comfyui_url"]
    llm = patch.get("llm") or {}
    for key in ("base_url", "api_key", "model"):
        if llm.get(key) is not None:
            doc["llm"][key] = llm[key]
    row = await session.get(Setting, 1)
    if row is None:
        session.add(Setting(id=1, doc=doc))
    else:
        row.doc = doc
    await session.commit()
    return doc


def masked(doc: dict) -> dict:
    return {
        "comfyui_url": doc["comfyui_url"],
        "llm": {
            "base_url": doc["llm"]["base_url"],
            "model": doc["llm"]["model"],
            "api_key_set": doc["llm"]["api_key"] != "",
        },
    }
