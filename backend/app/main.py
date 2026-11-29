from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.db import data_dir, make_engine, make_session_maker
from app.generations_svc import cancel_pollers, recover_pending
from app.models import Base
from app.routes.generations_routes import router as generations_router
from app.routes.pairs_routes import router as pairs_router
from app.routes.settings_routes import router as settings_router
from app.routes.templates_routes import router as templates_router
from app.routes.uploads_routes import router as uploads_router
from app.settings_svc import get_doc


def create_app() -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        async with app.state.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with app.state.session_maker() as session:
            await get_doc(session)  # env-seeds settings on first boot only
        await recover_pending(app)
        try:
            yield
        finally:
            await cancel_pollers()
            await app.state.engine.dispose()

    app = FastAPI(title="Motif", lifespan=lifespan)
    app.state.engine = make_engine()
    app.state.session_maker = make_session_maker(app.state.engine)
    app.state.data_dir = data_dir()
    app.include_router(settings_router)
    app.include_router(pairs_router)
    app.include_router(templates_router)
    app.include_router(uploads_router)
    app.include_router(generations_router)

    @app.get("/api/health")
    async def health():
        return {"status": "ok"}

    return app
