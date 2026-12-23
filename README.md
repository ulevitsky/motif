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

## Chat

**Chat** is a plain conversation with the LLM configured in **Settings** (base URL, model,
API key). The reply streams in as it is generated. Enter sends and Shift+Enter adds a
line; **New chat** starts over. The conversation is kept only in your browser: it survives
reloading the page, but it is not stored in Motif's database. Each request sends the most
recent 200 messages.

The header LED checks the configured LLM model every 15 seconds. It is green for GPU,
amber for CPU, and red when the model is unavailable. To enable device reporting,
set `MOTIF_ATOMIC_SESSIONS_URL` to the same Atomic instance’s authenticated sessions
endpoint reachable from the Motif backend (`/api/core/sessions` on the Atomic Server
admin listener, or `/atomic/v1/sessions` on the Atomic Chat core control listener). Set
`MOTIF_ATOMIC_SESSIONS_TOKEN` to that listener’s bearer token in the Motif backend
environment. The LED is gray when the model is online and its device is unknown.

## Prompt enhancement

Use **Enhance prompts** in the Generate editor (the old Pairs library is merged in
there, with saved-prompt versions and their notes) to select an enhancement
profile, configured LLM provider and model, mode (Refine, Expand, Creative or
Validate), and target (positive, negative or both). Enter rough ideas directly in
the positive prompt. Optional instructions, output language, exact locked fragments
(one per line), and supported inference parameters are available in the panel.

Results stay in a review showing original and editable enhanced text, highlighted
differences, ambiguities, contradictions, suggestions, and an optional aspect-ratio
recommendation. Accept each side independently, dismiss the remaining changes,
regenerate, or save a named variant in the existing prompt library. Changes are
never automatically applied. Aspect-ratio recommendations never alter generation
settings. If the editor changes during a request, acceptance is blocked until a
new enhancement is requested. Locked fragments and non-targeted prompts are
checked on the server, including after manual review edits.

**Profiles** imports the supplied system prompt as the built-in **Qwen-Image**
profile. Profiles are editable, independently versioned JSON resources with display
name, description, system prompt, modes, inference defaults, and image model family.
Save creates a new immutable version; earlier versions remain available for export
and duplication. Import/export uses the same JSON format. To ship another built-in
profile, add a validated JSON file under `backend/app/profiles/`; users can also
import profiles in the UI without changing the engine.

**Settings** keeps the existing primary OpenAI-compatible LLM configuration and
allows additional compatible endpoints. Configure each provider's JSON schema,
JSON object, or prompt-only JSON support, supported inference parameters, and token
parameter (`max_tokens` or `max_completion_tokens`). Unsupported inference options
are omitted. API keys stay server-side. A profile is independent of the enhancing
provider/model and the actual ComfyUI checkpoint selected in **Templates**.

Default temperatures are 0.3 for Refine/Validate, 0.5 for Expand, and 0.8 for Creative,
with 4096 output tokens. Profile defaults and request overrides are configurable.
Provider errors, refusals, timeouts, truncation, malformed JSON, and invalid locked
content leave editor prompts untouched. Saved variants and accepted versions retain
original/result prompts, exact profile/version snapshot, provider/model, mode,
instructions, locks, effective inference settings, timestamp, and acceptance choices.
Inspect this metadata in the Generate version history.

```bash
cd backend
python -m pytest
# from frontend/
npm test
npm run build
npm run lint
```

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
