from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.db import data_dir, make_engine, make_session_maker
from app.models import Base


def create_app() -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        async with app.state.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        yield

    app = FastAPI(title="Motif", lifespan=lifespan)
    app.state.engine = make_engine()
    app.state.session_maker = make_session_maker(app.state.engine)
    app.state.data_dir = data_dir()

    @app.get("/api/health")
    async def health():
        return {"status": "ok"}

    return app
