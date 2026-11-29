# Motif

A local, single-user tool for prompt-driven image generation with ComfyUI:
compose positive/negative prompt pairs, have an OpenAI-compatible LLM turn rough ideas
into detailed editable prompts, and keep a full re-runnable history of every generation.
See `docs/architecture.md` for the design.

## Development

```bash
# backend (terminal 1)
cd backend
python3 -m venv .venv
.venv/bin/pip install -e ".[dev]"
.venv/bin/uvicorn app.main:create_app --factory --port "${MOTIF_PORT:-8000}"

# frontend (terminal 2)
cd frontend
npm install
npm run dev   # proxies /api to the backend on :8000
```

Data lives in `backend/data/` (override with `MOTIF_DATA_DIR`).
Configuration is in the app's Settings tab: ComfyUI URL, LLM base URL (include `/v1`),
model, API key. Environment variables (`MOTIF_COMFYUI_URL`, `MOTIF_LLM_BASE_URL`,
`MOTIF_LLM_API_KEY`, `MOTIF_LLM_MODEL`) seed the settings on first boot only.

## Docker

```bash
docker compose up --build
# app on http://127.0.0.1:8000 ; SQLite and images persist in the motif-data volume
docker compose down        # stops; add -v to wipe data
```

Point `MOTIF_COMFYUI_URL` at wherever ComfyUI runs. `host.docker.internal` resolves to
the Docker host via `extra_hosts` (Linux included).

Set `MOTIF_PORT` to pick a different host port (default 8000) — Compose, the Vite dev
proxy and the README commands all honour it:
