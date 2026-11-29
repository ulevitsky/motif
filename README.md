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

Set `MOTIF_PORT` to pick a different host port (default 8000).
By default the app only listens on `127.0.0.1`. To use it from other devices on your
network, set `MOTIF_BIND=0.0.0.0`:

```bash
MOTIF_BIND=0.0.0.0 MOTIF_PORT=8000 docker compose up
```

**Heads-up:** Motif has no authentication (single-user by design). `MOTIF_BIND=0.0.0.0`
means anyone who can reach the port can read your prompt history and run generations
using your configured models/keys — your ComfyUI/LLM API keys never leave the server
(the browser only ever talks to Motif itself), but the tool itself is unguarded. Put a
reverse proxy with auth in front of it if that matters.
