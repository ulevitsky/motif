from contextlib import asynccontextmanager
import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse

from app.db import data_dir, make_engine, make_session_maker
from app.generations_svc import cancel_pollers, recover_pending
from app.image_models import seed_models
from app.routes.models_routes import router as models_router
from app.enhancement_profiles import seed_profiles, router as profiles_router
from app.enhancement_providers import router as providers_router
from app.enhancement import router as enhancement_router
from app.models import Base
from app.routes.generations_routes import router as generations_router
from app.routes.chat_routes import router as chat_router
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
            await seed_models(session)
            await seed_profiles(session)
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
    app.include_router(models_router)
    app.include_router(profiles_router)
    app.include_router(providers_router)
    app.include_router(enhancement_router)
    app.include_router(pairs_router)
    app.include_router(templates_router)
    app.include_router(chat_router)
    app.include_router(uploads_router)
    app.include_router(generations_router)

    @app.get("/api/health")
    async def health():
        return {"status": "ok"}

    # unknown /api/* paths are errors, not the SPA shell (registered last of the API
    # routes, before the SPA catch-all below)
    @app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "DELETE"], include_in_schema=False)
    async def api_not_found(rest: str):
        raise HTTPException(status_code=404, detail="Not Found")

    static_dir = os.environ.get("MOTIF_STATIC_DIR")
    if static_dir and (Path(static_dir) / "index.html").is_file():
        root = Path(static_dir).resolve()

        # registered last: /api/* always matches first; serves the built SPA
        @app.get("/{spa_path:path}", include_in_schema=False)
        async def spa(spa_path: str):
            candidate = (root / spa_path).resolve()
            if spa_path and candidate.is_file() and root in candidate.parents:
                return FileResponse(candidate)
            return FileResponse(root / "index.html")

    return app
