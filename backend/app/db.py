import os
from pathlib import Path

from fastapi import Request
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine


def data_dir() -> Path:
    d = Path(os.environ.get("MOTIF_DATA_DIR", "data"))
    d.mkdir(parents=True, exist_ok=True)
    return d


def make_engine(data: Path | None = None) -> AsyncEngine:
    data = data or data_dir()
    engine = create_async_engine(f"sqlite+aiosqlite:///{data / 'app.db'}")

    @event.listens_for(engine.sync_engine, "connect")
    def _foreign_keys(dbapi_conn, _record):
        dbapi_conn.execute("PRAGMA foreign_keys=ON")

    return engine


def make_session_maker(engine: AsyncEngine) -> async_sessionmaker:
    return async_sessionmaker(engine, expire_on_commit=False)


async def get_session(request: Request):
    async with request.app.state.session_maker() as session:
        yield session
