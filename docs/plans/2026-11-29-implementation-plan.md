# Motif v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Motif v1 — a local single-user ComfyUI prompt/generation front-end with LLM-assisted prompt pairs, workflow templating, and a full re-runnable history.

**Architecture:** One FastAPI backend owning SQLite and all ComfyUI/LLM traffic, a React SPA it serves at `/` (dev: Vite proxy), Docker Compose packaging, everything per `docs/architecture.md`.

**Tech Stack:** Python 3.12, FastAPI, SQLAlchemy 2 (async) + aiosqlite + Alembic, httpx, pytest + starlette TestClient + httpx.MockTransport; React 18 + Vite + TypeScript + react-router-dom; Docker Compose.

**Spec:** `docs/architecture.md` — the plan argues from it; executors read both.

## Global Constraints

- Repo layout: `backend/` (Python package `app`), `frontend/` (Vite SPA), `Dockerfile`, `docker-compose.yml`, `README.md` at root.
- Runtime deps (pin exactly these, nothing more): `fastapi`, `uvicorn[standard]`, `sqlalchemy>=2.0`, `aiosqlite`, `alembic`, `httpx`, `pydantic>=2`, `python-multipart`. Dev: `pytest`, `pytest-asyncio` (`asyncio_mode = "auto"`).
- Frontend deps: `react`, `react-dom`, `react-router-dom`; dev: `vite`, `@vitejs/plugin-react`, `typescript`, `@types/react`, `@types/react-dom`. No UI/CSS framework, no other additions.
- All ComfyUI and LLM traffic goes through `app/comfy.py` / `app/llm.py` only. Those two modules are the only places that construct httpx calls against those endpoints.
- Data dir from `MOTIF_DATA_DIR` (default `data/`): SQLite at `<data_dir>/app.db`, images `<data_dir>/images/<generation_id>/`, inputs `<data_dir>/inputs/`. `MOTIF_STATIC_DIR` (optional) serves the built SPA.
- Datetimes stored UTC, serialized ISO-8601 with `Z`.
- No auth; FastAPI binds `0.0.0.0` inside the container only — Compose publishes `127.0.0.1:8000:8000`.
- Conventional commits (`feat:`, `test:`, `chore:`, `fix:`, `docs:`), one commit per task.
- Tests never touch a real network; everything goes through injected `httpx.MockTransport`.

## Review Focus

1. User pastes a **UI-format workflow export** (has `nodes`/`links` arrays, not `class_type` map) into template import — it must fail with a readable 400 pointing at "Save (API format), not the UI export". *(Pinned: Task 6, `test_import_rejects_ui_format`)*
2. **Re-run after the template is edited or deleted** must still be byte-exact — no dependency on current template state. *(Pinned: Task 8, `test_rerun_verbatim_after_template_delete`)*
3. A finished history entry with **empty `outputs`** must complete the job as `done` with zero images, not hang or 500. *(Pinned: Task 8, `test_empty_outputs_completes`)*
4. **Text nodes unreachable from any sampler** (scan finds no `positive`/`negative` links) must import with empty defaults and expose candidates for manual mapping. *(Pinned: Task 4, `test_scan_orphans_no_sampler_defaults`)*
5. **Non-image or >20 MB uploads** must be rejected with 400, never written to disk. *(Pinned: Task 7, `test_upload_rejects_non_image`)*

---

### Task 1: Backend scaffold, full schema, Alembic, health route

**Files:**
- Create: `backend/pyproject.toml`, `backend/app/__init__.py`, `backend/app/main.py`, `backend/app/db.py`, `backend/app/models.py`, `backend/alembic.ini`, `backend/alembic/env.py`, `backend/tests/conftest.py`, `backend/tests/test_schema.py`

**Interfaces (produces, consumed by every later backend task):**
- `app.db`: `engine`, `async_session_maker`, `async def get_session()` (FastAPI dependency yielding `AsyncSession`)
- `app.models`: `Base`, `Setting`, `Template`, `PromptPair`, `PairVersion`, `Generation`, `GenerationImage`, `InputImage`
- `app.main`: `create_app()` → FastAPI (lifespan hooks added later; `GET /api/health` → `{"status": "ok"}` now)
- `tests/conftest.py`: `data_dir` fixture (tmp_path, sets `MOTIF_DATA_DIR` env), `client` fixture (starlette `TestClient(create_app())`, lifespan on)

Schema — column names/types exactly (JSON = SQLAlchemy `JSON`; ids `int` PK):

```python
Setting:     id (default 1), doc: JSON
Template:    id, name: str, api_json: JSON, slot_map: JSON,
             inpaint_shaped: bool False, validated: bool False, created_at, updated_at
PromptPair:  id, title: str, created_at
PairVersion: id, pair_id FK prompt_pairs.id CASCADE, version_no: int,
             positive: str, negative: str, origin: str, note: str "",
             created_at;  UniqueConstraint(pair_id, version_no)
Generation:  id, pair_version_id FK nullable, positive: str, negative: str,
             template_id: int | None (plain int — no FK; history survives template delete),
             input_image_id: int | None (plain int),
             params_json: JSON, rendered_json: JSON, status: str,
             comfy_prompt_id: str | None, error: str | None, created_at, finished_at | None
GenerationImage: id, generation_id FK CASCADE, filename, path, meta: JSON
InputImage:  id, filename, path, comfy_name, created_at
```

- [ ] **Step 1: write failing tests** `backend/tests/test_schema.py`: (a) `test_health` — `client.get("/api/health").json() == {"status": "ok"}`; (b) `test_upgrade_head_creates_all_tables` — run `alembic upgrade head` with `Config("alembic.ini")` but SQLAlchemy URL redirected to a tmp file, then reflect and assert table names ⊇ the seven above.
- [ ] **Step 2:** `pytest tests/test_schema.py -v` → FAIL (imports missing).
- [ ] **Step 3: implement.** `pyproject.toml` with exact dep list; `db.py` (async engine `sqlite+aiosqlite:///{data_dir}/app.db`); `models.py` exactly as above; `alembic.ini` + `env.py` (sync `sqlite:///` URL for migrations, driven by `MOTIF_DATA_DIR`); `main.py` with health route; `conftest.py` fixtures. Generate initial migration (`alembic revision --autogenerate -m "init"`), commit it.
- [ ] **Step 4:** `pytest tests/test_schema.py -v` → 2 PASS.
- [ ] **Step 5:** `git add backend && git commit -m "chore: backend scaffold, schema, alembic init"`

### Task 2: Settings service + routes

**Files:** Create `backend/app/settings_svc.py`, `backend/app/routes/__init__.py`, `backend/app/routes/settings_routes.py`; Modify `app/main.py` (include router, lifespan seeds settings from env); Test `backend/tests/test_settings.py`

**Interfaces:**
- `get_settings(session) -> dict`, `save_settings(session, patch: dict) -> dict`, `env_seed() -> dict` — doc shape `{"comfyui_url": str, "llm": {"base_url": str, "api_key": str, "model": str}}`
- Routes: `GET /api/settings` → `{"comfyui_url", "llm": {"base_url", "model", "api_key_set": bool}}` (mask via `"api_key_set": bool(doc.llm.api_key != "")`, never include `api_key`); `PUT /api/settings` body same shape (missing keys keep current values). The two test endpoints (`/test-comfyui`, `/test-llm`) arrive with the adapter tasks (3 and 5) that own each client.
- `env_seed()` reads `MOTIF_COMFYUI_URL`, `MOTIF_LLM_BASE_URL`, `MOTIF_LLM_API_KEY`, `MOTIF_LLM_MODEL`; lifespan writes them only when the settings row is absent.

- [ ] **Step 1: failing tests** — env seed on fresh DB; `PUT` then `GET` roundtrip; `GET` masks key (`"api_key_set" is True and "api_key" not in body`).
- [ ] **Step 2:** `pytest tests/test_settings.py -v` → FAIL.
- [ ] **Step 3: implement** service + routes; include router in `main.py`; lifespan calls `env_seed` logic.
- [ ] **Step 4:** `pytest tests/test_settings.py -v` → PASS.
- [ ] **Step 5:** commit `feat: settings service and routes`

### Task 3: ComfyUI adapter with recorded contract tests

**Files:** Create `backend/app/comfy.py`, `backend/app/deps.py`, `backend/app/routes/settings_routes.py`; Modify: `app/main.py` (lifespan seeds settings from env); Create fixtures `backend/tests/fixtures/comfy/queue_ok.json`, `queue_node_error.json`, `history_success.json`, `history_error.json`, `empty_outputs.json`, `upload_ok.json`; Test `backend/tests/test_comfy.py`

**Interfaces (consumed by Tasks 6, 8):**

```python
class ComfyError(Exception):  # carries .node_errors (dict), .detail (str)

class ImageRef(TypedDict):    # {"node_id": str, "filename": str, "subfolder": str, "type": str}

class ComfyClient:
    def __init__(self, base_url: str, transport: httpx.AsyncBaseTransport | None = None)
    async def queue_prompt(self, api_json: dict) -> str                       # → prompt_id; 400 → ComfyError with body node_errors
    async def get_history(self, prompt_id: str) -> dict | None                # None while queued/running
    @staticmethod
    def extract_output_images(history_entry: dict) -> list[ImageRef]          # collect outputs[*].images
    async def fetch_image(self, ref: ImageRef) -> bytes                       # GET /view?filename&subfolder&type
    async def upload_image(self, data: bytes, filename: str, mime: str) -> str  # POST /upload/image; returns body["name"]
    async def get_object_info(self, node_class: str | None = None) -> dict    # returns {"output_name": {"input": {"name": {"type"/"default"}}, "input": {"required": {...}}}}-style raw body

def get_comfy(session) -> ComfyClient          # FastAPI dep: ComfyClient(settings.comfyui_url)
```

Also in this task: `POST /api/settings/test-comfyui` → `POST /object_info` reachability check → `{"ok": bool, "detail": str}`, catching everything (exception → `ok false`).

Fixture payloads (exact): `queue_ok.json` = `{"prompt_id": "p-1", "number": 1, "node_errors": {}}`; `queue_node_error.json` = `{"error": {"type": "prompt_outputs_failed_validation", "message": "Prompt outputs failed validation"}}`, `"node_errors": {"3": {"errors": [{"type": "value_not_in_list", "message": "Value not in list"}]}}`; `history_success.json` = `{"p-1": {"status": {"status_str": "success", "completed": true}, "outputs": {"9": {"images": [{"filename": "ComfyUI_0001_.png", "subfolder": "", "type": "output"}]}}}}`; `history_error.json` — `status.status_str == "error"` and `"outputs": {}`; `empty_outputs.json` — success + `"outputs": {}`; `upload_ok.json` — `{"name": "cat_00001_.png", "subfolder": "", "type": "input"}`.

- [ ] **Step 1: failing tests** — queue returns `"p-1"`; 400 raises `ComfyError` whose detail names node `"3"`; `get_history` returns `"p-1"` entry for 200, `None` for `{}`; `extract_output_images` returns the one ref; `fetch_image` returns recorded bytes; `upload_image` returns `"cat_00001_.png"`; `get_object_info("KSampler")` reaches `GET /object_info/KSampler`; route test: `test-comfyui` with overridden `get_comfy` returning a working client → `ok true`, and one that raises → `ok false`.
- [ ] **Step 2:** `pytest tests/test_comfy.py -v` → FAIL.
- [ ] **Step 3: implement** `ComfyClient` with a module-level `MockTransport` builder from these fixtures (used by tests via `transport=` injection); `deps.py` with `get_comfy`; register the test endpoint in `settings_routes.py`.
- [ ] **Step 4:** `pytest tests/test_comfy.py -v` → PASS.
- [ ] **Step 5:** commit `feat: comfyui adapter with recorded contracts`

### Task 4: Workflow scanner + renderer (pure logic, most-tested unit)

**Files:** Create `backend/app/workflow.py`, `backend/tests/fixtures/minimal_txt2img.json`, `backend/tests/test_workflow.py` (img2img + hires fixtures are dict-literals derived from the txt2img fixture, exact diffs below)

**Interfaces:**

```python
@dataclass Param: node: str; input: str; type: str; default: Any
@dataclass SlotMap: positive: list[str]; negative: list[str]; image: str | None; params: dict[str, Param]

@dataclass ScanResult: slot_map: SlotMap; candidates: list[str]  # all CLIPTextEncode node ids
                       inpaint_shaped: bool

def scan(api_json: dict) -> ScanResult      # raises ValueError("...Save (API format)...") on UI-format input
def render(api_json: dict, slot_map: SlotMap, *, positive: str, negative: str,
           params: dict[str, Any], image_name: str | None = None) -> dict   # params[n]=None → seed randomize
def resolve_param(param: Param, value: Any) -> Any              # None on seed → random.randint(0, 2**53 - 1)
```

Scan algorithm: reject input whose top level has `nodes`/`links` keys (UI format) with `ValueError`; `positive`/`negative` = for every node having input keys `positive`/`negative`, follow the link `["<nid>", 0]` to its origin node and keep it if `class_type == "CLIPTextEncode"` (dedupe, first-seen order; empty lists when nothing links and manual mapping is required); `image` = first node with `class_type == "LoadImage"`; `inpaint_shaped` = any node `class_type == "LoadImageMask"`; params: for nodes with `class_type in {"KSampler", "KSamplerAdvanced", "SamplerCustom", "SamplerCustomAdvanced"}`, each present input in `{"seed", "steps", "cfg", "denoise", "sampler_name", "scheduler"}` becomes a `Param` with `default` = current value, `type` = `"int"` for seed/steps, `"float"` for cfg/denoise, `"str"` for sampler_name/scheduler. `candidates` = all `CLIPTextEncode` node ids.

Render algorithm: deep-copy; for each id in positive/negative lists set `inputs["text"]`; `image_name` → `inputs["image"]` on the image node; each param via `resolve_param` (seed `None` → fresh random int, recorded as the value that lands in the node, not left as `None`).

Fixture `minimal_txt2img.json` (node ids are the test contract):

```json
{
  "3": {"class_type": "KSampler", "inputs": {"seed": 834102593, "steps": 25, "cfg": 7.0, "sampler_name": "euler", "scheduler": "normal", "denoise": 1.0, "model": ["4", 0], "positive": ["6", 0], "negative": ["7", 0], "latent_image": ["5", 0]}},
  "4": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "sd_xl_base_1.0.safetensors"}},
  "5": {"class_type": "EmptyLatentImage", "inputs": {"width": 1024, "height": 1024, "batch_size": 1}},
  "6": {"class_type": "CLIPTextEncode", "inputs": {"text": "PositivePrompt", "clip": ["4", 1]}},
  "7": {"class_type": "CLIPTextEncode", "inputs": {"text": "NegativePrompt", "clip": ["4", 1]}},
  "8": {"class_type": "VAEDecode", "inputs": {"samples": ["3", 0], "vae": ["4", 2]}},
  "9": {"class_type": "SaveImage", "inputs": {"filename_prefix": "ComfyUI", "images": ["8", 0]}}
}
```

img2img test fixture = same dict plus: remove node `"5"`, add `"10": {"class_type": "LoadImage", "inputs": {"image": "cat.png"}}` and `"11": {"class_type": "VAEEncode", "inputs": {"pixels": ["10", 0], "vae": ["4", 2]}}`, and in node `"3"` point `"latent_image"` to `["11", 0]` and set `"denoise": 0.65`. hires test fixture = txt2img plus `"20": {"class_type": "KSampler", "inputs": {"seed": 11, "steps": 20, "cfg": 7.0, "sampler_name": "euler", "scheduler": "normal", "denoise": 0.4, "model": ["4", 0], "positive": ["21", 0], "negative": ["22", 0], "latent_image": ["3", 0]}}`, `"21"/"22"` CLIPTextEncode nodes (`"clip": ["4", 1]`).

- [ ] **Step 1: failing tests** — `scan(txt2img)`: positive `["6"]`, negative `["7"]`, image None, params contains seed/steps/cfg/sampler_name/scheduler/denoise on node `"3"` with those types/defaults; `scan(hires)` → positive `["6", "21"]`, negative `["7", "22"]`; `scan(img2img)` → image `"10"`; inpaint fixture (load a `LoadImageMask` node) → `inpaint_shaped True`; `test_scan_orphans_no_sampler_defaults` — a workflow with two `CLIPTextEncode` nodes and only an `EmptyLatentImage`+`VAEDecode`+`SaveImage` chain → positive `[]`, negative `[]`, candidates both ids; UI-format input → `ValueError` mentioning "Save (API format)"; `render` injects both texts into all mapped nodes without mutating the input dict (`api_json["6"]["inputs"]["text"] == "PositivePrompt"` afterwards), sets `image_name`, and `render(..., params={"seed": None})` returns a rendered JSON whose node `"3"` seed is a fresh `int in range(0, 2**53)`.
- [ ] **Step 2:** `pytest tests/test_workflow.py -v` → FAIL.
- [ ] **Step 3: implement** `scan`/`render`/`resolve_param` exactly per algorithms above.
- [ ] **Step 4:** `pytest tests/test_workflow.py -v` → PASS.
- [ ] **Step 5:** commit `feat: workflow scanner and renderer`

### Task 5: LLM adapter + prompt pairs service and routes

**Files:** Create `backend/app/llm.py`, `backend/app/pairs_svc.py`, `backend/app/routes/pairs_routes.py`; Modify: `backend/app/deps.py` (add `get_llm`), `app/routes/settings_routes.py` (add `POST /api/settings/test-llm`, same shape as Task 3's endpoint, catching `LLMError`); Test `backend/tests/test_llm.py`, `backend/tests/test_pairs.py`

**Interfaces:**

```python
class LLMError(Exception): .detail: str
class LLMClient:
    def __init__(self, base_url: str, api_key: str, model: str, transport=None)
    async def expand(self, idea: str) -> dict                          # {"positive","negative"}
    async def refine(self, positive: str, negative: str, instruction: str) -> dict
def parse_json_reply(text: str) -> dict     # strip code fences, take first balanced {...}; raises LLMError
def get_llm(session) -> LLMClient           # FastAPI dep from settings; raises LLMError on 4xx/5xx/network
```

Both calls POST `{base_url}/chat/completions` (settings `base_url` includes the `/v1` prefix), body `{"model", "messages": [system, user], "response_format": {"type": "json_object"}}`, `Authorization: Bearer` only when key non-empty. System prompts instruct: respond with only JSON `{"positive", "negative"}`; expand turns a short idea into a detailed image-generation prompt pair; refine applies the instruction while preserving subject. LLM endpoint unreachable/malformed → `LLMError` with readable detail.

Routes: `POST /api/expand` `{"idea": str}` → `{"positive","negative"}`; `POST /api/refine` `{"positive","negative","instruction"}` → same — both stateless (drafts, never persist); `GET /api/pairs` → `[{"id","title","created_at","current": {"version_no","positive","negative"}}]`; `POST /api/pairs` `{"title","positive","negative","origin"` (manual|llm_expand|llm_refine, default manual)`}` → pair row with version 1; `GET /api/pairs/{id}` → `{"id","title","versions": [{"version_no","positive","negative","origin","note","created_at"}]}` ascending; `POST /api/pairs/{id}/versions` `{"positive","negative","note"?,"origin"?}` → next `version_no = max + 1`. (Revert is the client re-sending an old version's text here — no dedicated endpoint.)

- [ ] **Step 1: failing tests** — MockTransport `chat/completions` reply with JSON content: `expand` returns the pair and the request carried `Authorization` when a key is set; `refine` passes instruction; `parse_json_reply("Sure! {\"positive\": \"a\", \"negative\": \"b\"} hope that helps")` → the dict (Review-class: prose-wrapped replies); garbage text → `LLMError`; `test-llm` route → `ok true/false` via dependency override; routes: create pair → version 1 with chosen origin; add version → version_no 2; `GET /api/pairs/{id}` lists both; `/api/expand` route returns the LLM pair via dependency override with `MockTransport`; `GET /api/pairs` includes current = newest.
- [ ] **Step 2:** `pytest tests/test_llm.py tests/test_pairs.py -v` → FAIL.
- [ ] **Step 3: implement** client, service, routes; deps `get_llm`; register the test-llm endpoint.
- [ ] **Step 4:** both test files PASS.
- [ ] **Step 5:** commit `feat: llm adapter and prompt pairs`

### Task 6: Workflow templates — import, scan, mapping, delete

**Files:** Create `backend/app/templates_svc.py`, `backend/app/routes/templates_routes.py`; Modify: `app/main.py`; Test `backend/tests/test_templates.py`

**Interfaces:**
- Routes: `POST /api/templates` `{"name": str, "api_json": dict}` → `{"id","name","slot_map","candidates","inpaint_shaped","validated"}`; `GET /api/templates` → same shape list; `GET /api/templates/{id}` → adds `name`, `api_json`; `PUT /api/templates/{id}/slots` body = the full `slot_map` as `{"positive": [str], "negative": [str], "image": str|null, "params": {name: {"node","input","type","default"}}}` (name is immutable after import); `DELETE /api/templates/{id}` → 204; `GET /api/templates/object-info/{node_class}` → passthrough of `ComfyClient.get_object_info`.
- Import: run `workflow.scan`; template row persists `slot_map`, `candidates` inside slot_map dict? No — store `slot_map` alone; `candidates` recomputed by `scan` on read for the detail route. After scan, best-effort validation: if settings has a ComfyUI URL, try `get_object_info()` once — success → `validated=True` (and each `Param.type` confirmed against object_info when the class exists); any failure → `validated=False`, import still 201 (Review-class: offline import).
- Running an `inpaint_shaped` template is rejected at submit time (Task 8), not at import.

- [ ] **Step 1: failing tests** — import txt2img fixture → `slot_map.positive == ["6"]`, params include `seed`, `validated False` when the comfy dependency is overridden to raise; `test_import_rejects_ui_format` — body `{"nodes": [...], "links": []}` → 400 with "Save (API format)" in the detail; `PUT /api/templates/{id}/slots` changes positive to a candidate id; DELETE → 204 and subsequent GET 404; GET detail returns candidates.
- [ ] **Step 2:** `pytest tests/test_templates.py -v` → FAIL.
- [ ] **Step 3: implement** service + routes.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** commit `feat: workflow templates`

### Task 7: Input-image uploads

**Files:** Create `backend/app/uploads_svc.py`, `backend/app/routes/uploads_routes.py`; Modify: `app/main.py`; Test `backend/tests/test_uploads.py`

**Interfaces:** `POST /api/uploads` (multipart `file`) → `{"id", "filename", "comfy_name"}` — validates content type starts with `image/` and body ≤ 20 MB (else 400, nothing on disk); archives bytes to `<data_dir>/inputs/<uuid>_<safename>`; calls `ComfyClient.upload_image`; stores row with the returned `comfy_name`.

- [ ] **Step 1: failing tests** — png upload via `MockTransport` returning the recorded `upload_ok.json` → row exists, file exists on disk, `comfy_name == "cat_00001_.png"`; `test_upload_rejects_non_image` — text/plain → 400, no row, no file; oversize (>20 MB body) → 400.
- [ ] **Step 2:** FAIL. **Step 3: implement.** **Step 4:** PASS.
- [ ] **Step 5:** commit `feat: input image uploads`

### Task 8: Generations — submit, poll, archive, history, re-run, recovery

**Files:** Create `backend/app/generations_svc.py`, `backend/app/routes/generations_routes.py`; Modify: `app/main.py` (router + lifespan recovery); Test `backend/tests/test_generations.py`

**Interfaces:**

```python
async def submit(session, comfy, body) -> dict          # POST /api/generations
def spawn_poller(generation_id: int, prompt_id: str) -> asyncio.Task
async def poll(generation_id, prompt_id, lost_after_s: int = 600) -> None   # the loop
async def recover_pending() -> list[int]                # lifespan: spawn pollers for queued|running rows
```

- Routes: `POST /api/generations` `{"template_id": int, "pair_version_id": int | null, "positive": str, "negative": str, "input_image_id": int | null, "params": {"<name>": value | null}}` → 201 `{"id", "status"}`; `GET /api/generations?pair_id&template_id&status` → `[{"id","status","created_at","finished_at","positive","negative","template_name","images": [{"id","url","meta"}]}]` newest first; `GET /api/generations/{id}` → same + `params`, `error`; `POST /api/generations/{id}/rerun` → 201 new row; `GET /api/generations/{id}/images/{n}` (0-based) → `FileResponse` with image content type.
- Submit: template exists (404) and not `inpaint_shaped` (400 "not supported in v1"); render via Task 4 (`seed` param `null` ⇒ randomize), `image_name` = `comfy_name` of the `input_image`; create row: `status="queued"`, snapshot `rendered_json`, verbatim `positive`/`negative`, `params_json = {"params": <as-submitted>, "seed_resolved": <int|null>, "image_node": <id|null>, "input_image_id": <int|null>}`, `input_image_id`. Then `queue_prompt(rendered)`; `ComfyError` → row `status="error"`, `error=<node_errors detail>` and still 201 (the history card shows it).
- Poll loop (per row): every 1 s `get_history`; entry present → write images via `fetch_image` into `<data_dir>/images/<gen_id>/` (row per image, `meta = {"node_id","subfolder","type"}` — meta stores the source node, even when zero images), then `status="done"` (+ error text when `status_str=="error"`) and `finished_at=now`; empty `outputs` is still a `done` (Review-class pinned); if elapsed > 600 s and `prompt_id` is in neither `history` nor ComfyUI `/queue`, mark `status="lost"` with note; transient network errors keep polling.
- Re-run: load row; if `input_image_id`, `upload_image(<archived bytes>)` first and patch `rendered_json[<image_node>]["inputs"]["image"]` to the freshly returned `comfy_name` when different; then POST the stored `rendered_json` **verbatim** apart from that patch; new row snapshots it again.
- Recovery: on lifespan startup, `recover_pending()` re-spawns pollers for rows with `status in {"queued","running"}`.

- [ ] **Step 1: failing tests** — submit happy path (row queued, `rendered_json` equals Task-4 render output, `comfy_prompt_id == "p-1"`); submit on template with 400 node errors → row `error` with node detail in response; completion: with history_success fixture returning after first poll → `status="done"`, image file exists under `data/images/<id>/`, `GenerationImage.meta["node_id"] == "9"`; `test_empty_outputs_completes` — empty_outputs fixture → `done`, zero image rows; history_error fixture → `error` with ComfyUI's message; `test_rerun_verbatim_after_template_delete` — submit, delete the template row, rerun → second captured `POST /prompt` payload deep-equals the first (except possibly the patched image name), and the new row references no live template; loss: poller with no history and comfy `/queue` `{}` past the 600 s window (fake clock: poll twice via direct call with an adjusted threshold arg `lost_after_s: int = 600`) → `status="lost"`; `recover_pending` returns the queued row's id.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: implement** per the algorithms; register router; lifespan recovery.
- [ ] **Step 4:** PASS (whole backend suite green).
- [ ] **Step 5:** commit `feat: generations, polling, archive, rerun, recovery`

### Task 9: Frontend scaffold, API client, app shell, Settings view

**Files:** Create `frontend/` Vite react-ts app (`package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/types.ts`, `src/api.ts`, `src/App.css`), `src/views/SettingsView.tsx`; Modify: root `README.md` (dev run commands); Test: verify via build + manual route check

**Interfaces (TS mirrors the REST contract):** `types.ts` — `Settings {comfyui_url; llm: {base_url; model; api_key_set}}`, `APIResult {ok; detail}`, `PromptPairSummary {id; title; created_at; current: {version_no; positive; negative}}`, `PairDetail {id; title; versions: Version[]}`, `Version {version_no; positive; negative; origin; note; created_at}`, `TemplateSummary {id; name; slot_map; candidates; inpaint_shaped; validated}`, `GenerationSummary {id; status; created_at; finished_at; positive; negative; template_name; images: ImageMeta[]}`, `ImageMeta {id; url; meta}`. `api.ts` exports exactly: `getSettings`, `saveSettings`, `testComfyUI`, `testLLM`, `expand`, `refine`, `listPairs`, `createPair`, `getPair`, `addVersion`, `listTemplates`, `getTemplate`, `importTemplate`, `updateTemplate`, `deleteTemplate`, `objectInfo`, `uploadImage`, `createGeneration`, `listGenerations`, `getGeneration`, `rerunGeneration` — all typed against `types.ts`, base path `/api`, JSON error detail surfaced.
- [ ] **Step 1:** scaffold (`npm create vite@latest frontend -- --template react-ts` trimmed), install exact deps, `vite.config.ts` with `server.proxy: {"/api": "http://127.0.0.1:8000"}`.
- [ ] **Step 2:** write `types.ts` + `api.ts` + shell (tabs Generate / Pairs / Templates / History / Settings via react-router; Settings functional: edit URL/key/model, test buttons show `ok`/`detail`).
- [ ] **Step 3:** `npm run build` → clean (tsc + vite).
- [ ] **Step 4:** `curl <backend>/api/settings` shows the view's data is real (manual dev check with backend running).
- [ ] **Step 5:** commit `feat: frontend shell, api client, settings view`

### Task 10: Pairs library view

**Files:** Create `src/views/PairsView.tsx`; Modify: `App.tsx` (route)

- [ ] **Step 1:** list pairs; detail pane with all versions; textareas for positive/negative; "Expand from idea" box → `expand` → fills drafts; "Refine" box (instruction) → `refine` on current text; "Save to library" (new pair) and "Save as new version" (existing pair) with note input; "Revert" on any version = posts its text as a new version; origin select (manual/llm_expand/llm_refine) shown as save option defaulting by last action.
- [ ] **Step 2:** `npm run build` → clean.
- [ ] **Step 3:** commit `feat: pairs library view`

### Task 11: Templates view

**Files:** Create `src/views/TemplatesView.tsx`; Modify: `App.tsx`

- [ ] **Step 1:** import form (name + textarea for pasted JSON) → `importTemplate`; detail: candidate checkboxes for positive/negative lists (checked by scan defaults), image slot display, params exposure table (checkbox expose + default edit), `objectInfo` dropdowns for `sampler_name`/`scheduler`/`ckpt`-style params when available; inpaint_shaped banner "Not supported in v1"; save (PUT), delete with confirm.
- [ ] **Step 2:** `npm run build` → clean.
- [ ] **Step 3:** commit `feat: templates view`

### Task 12: Generate view

**Files:** Create `src/views/GenerateView.tsx`, `src/components/JobCard.tsx`; Modify: `App.tsx`

- [ ] **Step 1:** template select (loads detail); prompt source section — pair picker (pairs list, newest version) *or* draft textareas prefilled from the last expand (idea box here too); input-image file input when `slot_map.image` exists (→ `uploadImage`); params inputs from `slot_map.params` (seed blank = randomize shown as placeholder); Submit → `createGeneration` with `pair_version_id`/null, positive/negative verbatim as edited; `JobCard` polls `getGeneration` every 1 s while `queued|running` (placeholder images render from `images[].url`), shows `error` detail and ComfyUI node errors, images on `done`.
- [ ] **Step 2:** `npm run build` → clean.
- [ ] **Step 3:** commit `feat: generate view with live job card`

### Task 13: History view

**Files:** Create `src/views/HistoryView.tsx`; Modify: `App.tsx`

- [ ] **Step 1:** gallery grid of `listGenerations` with filters (pair, template, status); detail route/modal: verbatim positive/negative, resolved params, error, images (click → image URL), Re-run button (→ `rerunGeneration`, navigates to the new job); lost/error/done states styled.
- [ ] **Step 2:** `npm run build` → clean.
- [ ] **Step 3:** commit `feat: history view with rerun`

### Task 14: Docker packaging, Compose, README

**Files:** Create `Dockerfile`, `docker-compose.yml`, `.dockerignore`; Modify: `README.md` (run instructions, env var table)

- [ ] **Step 1:** multi-stage Dockerfile — stage 1 `node:20` builds `frontend/` to `dist`; stage 2 `python:3.12-slim` installs backend, copies `backend/app` + dist to `/app/static`; entrypoint script `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 8000` with `MOTIF_STATIC_DIR=/app/static`, `MOTIF_DATA_DIR=/data`.
- [ ] **Step 2:** `docker-compose.yml` exactly per spec (`127.0.0.1:8000:8000`, `motif-data:/data`, `MOTIF_COMFYUI_URL: http://host.docker.internal:8188`, `MOTIF_LLM_*` seeds, `host.docker.internal` added for Linux via `extra_hosts`).
- [ ] **Step 3:** verify — `docker compose build` succeeds; `docker compose up -d` → `curl -f http://127.0.0.1:8000/` serves the SPA and `/api/health` returns ok; `docker compose down -v`.
- [ ] **Step 4:** commit `feat: docker packaging and compose`
- [ ] **Step 5:** final whole-branch review (required by chosen execution method), then push `main`.
