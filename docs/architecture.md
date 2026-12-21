# Motif — Architecture Design

**Date:** 2026-11-29
**Working name:** "Motif" (placeholder — it's just the repo name, rename freely)

## Intent

Motif is a local, single-user tool that makes image generation with ComfyUI easy.
You compose **pairs of positive/negative prompts**; optionally an **LLM turns a rough
idea into a detailed, editable prompt pair** and refines it on further request; you then
run text-to-image or image+text-to-image generations on a ComfyUI instance and keep a
**full, re-runnable history** of every generation.

The LLM is any OpenAI-compatible endpoint the user configures (URL, optional API key,
model name). ComfyUI is any reachable instance; Motif requires no ComfyUI custom nodes,
patches, or modifications.

## Goals

1. Compose, save and version positive/negative prompt pairs.
2. Idea → LLM → detailed prompt pair as an editable draft; once saved to the library,
   LLM refinements and manual edits create new versions; editing never requires the LLM.
3. Run txt2img and img+txt2img via user-supplied ComfyUI workflows.
4. Full history: each generation links its prompt-pair version, workflow template,
   params and its result images; outputs are fetched back from ComfyUI, archived in the
   volume and shown in the app; one-click re-run.
5. Works with any OpenAI-compatible LLM API and any standard ComfyUI, local or remote.

## Non-goals (v1)

- Multi-user, auth, or hosting beyond the user's own machine.
- Visual workflow editor. Workflows come from ComfyUI's "Save (API format)" export;
  Motif maps slots onto them, it never builds or edits workflow graphs.
- Managing ComfyUI itself (models, custom nodes, queue control beyond display).
- Batch generation UI — one submit = one job; ComfyUI's own queue handles the rest.
- Inpainting (image + mask slots). The slot schema already allows named slots, so it
  is a small later addition; v1 maps at most one input image.
- Live websocket progress. v1 is plain request/response plus polling; prompt
  enhancement and expand/refine still work that way. Only chat streams its reply
  (see Chat below).

## Anti-goals

- Needing custom ComfyUI nodes or patches. If Motif requires one, this design failed.
- Losing prompt/history data on upgrade. Migrations exist from day one.
- LLM round-trips being mandatory. The tool is fully usable with the LLM offline.
- Secrets baked into the Docker image. They live in the volume only.

## System overview

```mermaid
flowchart LR
  UI["Browser — React SPA"]
  subgraph S["motif (Docker, FastAPI)"]
    API["REST API"]
    SVC["Services: pairs / templates / generations / settings"]
    ADP["ComfyUI adapter"]
    LLM["LLM adapter"]
    POLL["Job pollers"]
    DB[("SQLite /data/app.db")]
  end
  CU["ComfyUI (any reachable URL)"]
  OA["OpenAI-compatible LLM API"]

  UI --> API --> SVC
  SVC --> DB
  SVC --> ADP --> CU
  SVC --> LLM --> OA
  SVC --> POLL --> CU
```

One Docker service. The browser talks only to Motif's backend; the backend is the sole
client of ComfyUI and the LLM (ComfyUI CORS is unreliable, and Motif in Docker must
reach a ComfyUI on the host anyway).

## Components

### Backend — Python 3.12, FastAPI

Single process; modules map 1:1 to services:

- **settings** — ComfyUI URL, LLM base URL / API key / model, generation defaults.
  Seeded from environment variables on first boot; afterwards the DB wins.
- **pairs** — prompt pairs and their versions (see Data model). Owns the two LLM flows:
  *expand* (idea → pair) and *refine* (pair + instruction → pair).
- **templates** — import API-format workflow JSON, introspect it, store it with a slot
  map (see Template import, Key flows).
- **generations** — render a workflow from a template + pair version + params, submit to
  ComfyUI, poll, archive result images, record history, support re-run.
- **comfyui adapter** — the only code that speaks to ComfyUI (endpoints below).
- **llm adapter** — the only code that speaks to the LLM endpoint.
- **db** — SQLAlchemy 2 + Alembic migrations.

Concurrency: each submitted job gets a small asyncio polling task; cap concurrent
pollers (≈20). No internal queue — ComfyUI's queue is the queue.

### Frontend — React + Vite + TypeScript (any SPA works — it only consumes the REST API)

- **Generate** — pick a template; the form adapts to its slot map: prompt source (a
  library pair at any version, or an editable draft — the "idea → LLM" box lives here
  too), input image upload if the template has an image slot, exposed params.
  Submit → live job card → result images.
- **Pairs library** — list pairs, version history per pair, revert to any version,
  LLM expand/refine actions, free-text editing.
- **Templates** — import (paste or upload), validation errors from ComfyUI, slot-mapping
  confirmation, exposure of extra params.
- **History** — gallery grid with filters (pair, template, status); detail view with
  params, the exact prompt text that ran, and images; re-run button.
- **Settings** — ComfyUI URL + test button, LLM config + test button, defaults.
- **Chat** — a plain conversation with the configured LLM; the reply streams in and the
  thread is kept in the browser.

### Data — SQLite on the mounted volume

```
settings          singleton JSON: comfyui_url, llm{base_url, api_key, model}, defaults
template          id, name, api_json, slot_map, created_at, updated_at
prompt_pair       id, title, created_at
pair_version      id, pair_id, version_no, positive, negative,
                  origin (manual|llm_expand|llm_refine), note, created_at
generation        id, pair_version_id (nullable — ad-hoc draft runs), positive,
                  negative (the text that ran, verbatim), template_id, params_json,
                  rendered_json (exact workflow submitted), status
                  (queued|running|done|error|lost), comfy_prompt_id, error,
                  created_at, finished_at
generation_image  id, generation_id, filename, path, meta (incl. source node)
input_image       id, filename, path, comfy_name, created_at
```

Current version of a pair = highest `version_no` (no pointer to denormalize).
A generation records the exact text it ran and the exact rendered workflow JSON it
submitted; `pair_version_id` is provenance for filtering, not for reproduction.

Files on the volume: `/data/app.db`, images under `/data/images/<generation_id>/`,
archived input images under `/data/inputs/`.

### Docker packaging

```yaml
services:
  motif:
    build: .
    ports: ["127.0.0.1:8000:8000"]
    volumes: ["motif-data:/data"]
    environment:
      MOTIF_COMFYUI_URL: http://host.docker.internal:8188   # seed only; Settings UI overrides
      MOTIF_LLM_BASE_URL: ""                                 # same pattern
volumes:
  motif-data:
```

- Port bound to `127.0.0.1` by default — expose it consciously.
- `host.docker.internal` reaches a ComfyUI running on the host; point the URL anywhere
  else reachable from the container for remote instances.
- Env vars seed settings on first boot only; the Settings UI (DB) wins afterwards.
- Image is multi-stage: build the SPA, bundle it into the backend image.

## External contracts

### ComfyUI

| Endpoint | Use |
|---|---|
| `POST /prompt` | Queue a rendered workflow (API-format JSON). Returns `prompt_id`. A 400 carries `node_errors` — surfaced verbatim in the UI. |
| `GET /history/{prompt_id}` | Empty until the job finishes; then `status`, per-node `outputs` (image refs), and error messages. |
| `GET /view?filename=&subfolder=&type=` | Download an output (for archiving) or an input image. |
| `POST /upload/image` | Upload the user's input image before an img+txt2img run; the returned name goes into the image node. |
| `GET /object_info` (`/{node_class}`) | Node schemas: validate classes in an imported workflow; enum values (checkpoints, samplers, schedulers) become dropdown options for exposed params. |
| `GET /queue` | Queue-depth display only. |

**Introspection, decided:** ComfyUI does not expose the user's saved workflows over
HTTP reliably across versions, so Motif does not try to read them. The user exports a
workflow once via ComfyUI's **"Save (API format)"** and pastes/uploads it; introspection
is Motif scanning that JSON plus `object_info` for validation. This is why the workflow
is a per-template import rather than a live read.

### LLM (OpenAI-compatible)

`POST {base_url}/chat/completions` with optional `Authorization: Bearer <key>` and a
configured model name. The configured `base_url` includes the version prefix (e.g.
`.../v1`); Motif appends `/chat/completions`. Two server-owned prompt templates:

1. **expand(idea)** → JSON `{"positive": "...", "negative": "..."}` — one call yields the
   whole pair.
2. **refine(current pair, instruction)** → same shape.

Request `response_format: json_object` when the endpoint supports it; fall back to
extracting the first JSON object from the reply text. LLM failure is a visible error,
never a blocker — manual editing is untouched.

Chat calls the same endpoint with `stream: true`, no system message and no
`response_format` (see Chat).

## Key flows

**A — Idea → prompt pair.** User types a rough idea → `POST /api/expand` → LLM returns
`{positive, negative}` as an editable draft — nothing is persisted yet. The user edits
freely or sends an instruction ("make it moodier") → `POST /api/refine` → updated
draft. "Save to library" creates the pair with the current text as version 1; later
library edits and refines create subsequent versions; every version is kept, and
revert is a copy of an old version saved as newest. Drafts can run straight from the
Generate form; whatever text runs is recorded verbatim on the generation.

**B — Generation.** User picks template, pair version, optional input image, params →
backend renders the workflow: deep-copy `api_json`, write positive/negative into the
mapped text nodes, set the image node's uploaded name if any, fill exposed params
(seed "randomize" resolves to a concrete int at submit; the rendered JSON is
snapshotted onto the job row) → `POST /prompt` → job row `queued` → poll
`GET /history/{prompt_id}` (~1 s) until it appears → on success,
download each output via `GET /view` into `/data/images/<generation_id>/`, insert image
rows, mark `done` → on error, record ComfyUI's status/messages, mark `error`.

**C — Template import.** Paste/upload API-format JSON → scan: all `CLIPTextEncode`
and `TextEncode*` (Qwen-style) nodes are text-slot candidates; nodes with `positive`/`negative` inputs (KSampler and
friends) are link-followed to pick defaults for which text node is which — text slots
are *lists*, so hi-res-fix and two-sampler workflows get the pair in every text node;
the first `LoadImage`-class node is the image slot (one at most in v1; a
`LoadImageMask` node marks the template inpaint-shaped and unsupported for v1);
sampler-ish params (`seed`, `steps`, `cfg`, `sampler_name`, `scheduler`, `denoise`)
are auto-exposed, other inputs exposable by the user → validate against
`object_info` → user confirms the mapping in the Templates view → stored as a
template with its `slot_map`.

**Re-run.** `POST /api/generations/{id}/rerun` resubmits the generation's stored
`rendered_json` verbatim — independent of the template's current state, so later
slot-map edits or template deletion cannot break history. If the run used an input
image, its archived copy is re-uploaded first (patching the stored name if ComfyUI
kept it under a different one). A "new seed" re-run is a normal submit with randomize
on.

**Restart recovery.** On boot, jobs stuck in `queued`/`running` resume polling their
`comfy_prompt_id`. If ComfyUI's history doesn't know a job (e.g. ComfyUI restarted),
it is marked `lost` with a note rather than silently dropped.

## API sketch

```
GET/PUT  /api/settings                     POST /api/settings/test-comfyui | test-llm
GET/POST /api/pairs                        GET /api/pairs/{id} (with versions)
POST     /api/pairs/{id}/versions          (new version, manual save)
POST     /api/refine                       (LLM: text + instruction → text;
                                          stateless — drafts and library versions alike)
POST     /api/chat                          (SSE stream: reply pieces, an error, or [DONE])
POST     /api/expand                       (idea → pair draft, not persisted)
GET/POST /api/templates                    POST /api/templates/import
PUT      /api/templates/{id}/slots         DELETE /api/templates/{id}
POST     /api/generations                  GET  /api/generations?pair_id=&status=&template_id=
GET      /api/generations/{id}            POST /api/generations/{id}/rerun
GET      /api/generations/{id}/images/{n}  (file)
POST     /api/uploads                      (input image: archive + push to ComfyUI)
```

Job status reaches the UI by polling `GET /api/generations/{id}` — consistent with the
backend's own polling of ComfyUI, and no extra transport to build.

## Error handling & trust boundaries

- ComfyUI URL and LLM base URL are user-supplied: http/https only, no other schemes.
- ComfyUI `POST /prompt` 400 `node_errors` shown per node — e.g. a missing checkpoint
  is readable in the UI, not a mystery failure.
- Template import works with ComfyUI offline; `object_info` validation runs at the
  next test or submit and surfaces there.
- ComfyUI unreachable: settings "test" button reports it; Generate shows a banner;
  pending jobs keep retrying their poll, not crash.
- LLM errors are visible where triggered; nothing else stops.
- Poller crashes or image-fetch failures mark that job `error`, never the process.
- Uploads: images only, size-capped (~20 MB).
- API key: stored in the volume's SQLite (plaintext — accepted for a local single-user
  tool, flagged here deliberately), never echoed in full by `GET /api/settings`
  (masked), never baked into the image or logs.

## Testing

- Slot scanner and workflow renderer (pure logic) get unit tests against real exported
  fixtures: one SDXL txt2img and one img2img API-format workflow.
- Adapters get contract tests from recorded HTTP payloads (no live ComfyUI in CI);
  an optional smoke script hits a real instance.
- LLM prompt templates are reviewed by hand — prompt quality isn't unit-testable.

## Left to the builder

- UI layout, styling, component structure.
- Exact JSON-extraction fallback in the LLM adapter.
- Alembic scaffolding mechanics; fixtures sourcing for tests.
- Later, if wanted: websocket progress, LLM streaming, input-image cropping UX.

## Enhancement profiles and review

Enhancement uses the existing OpenAI-compatible `LLMClient` and settings document.
`enhancement_profile_versions` stores immutable `(profile_id, version)` documents;
`app/profiles/*.json` seeds built-ins without replacing edits. Profile import,
export, duplication and optimistic version updates use `/api/enhancement/profiles`.
The engine loads a profile's system prompt verbatim as the system message and sends
prompts, locks and request configuration as user JSON. Provider capability settings
control structured output and supported inference parameters. Output is parsed as
strict JSON and validated against the common review schema. Validate/non-targeted
outputs are restored from the input and missing locked fragments reject the result.

`EnhancementPanel` is shared by the Pairs and Generate editors. `/enhancement/run`
and `/enhancement/accept` do not persist or mutate prompt text. Accept rechecks the
constraints after manual edits; the editor additionally blocks stale reviews.
Named variants reuse PromptPair/PairVersion. `variant_enhancements` is optional
provenance keyed to an existing PairVersion, containing the original input, result,
profile snapshot, resolved provider/model/options, timestamp and accepted changes.
No generation settings are changed by enhancement. Existing databases gain the two
additive tables through the existing startup create-all path; Alembic also provides
the same schema for migration-managed installations.

## Chat

`POST /api/chat` takes 1–200 `user`/`assistant` messages and calls the main LLM with
`stream: true`. The reply reaches the browser with Server-Sent Events: one `data:`
event per reply piece (`{"delta": "..."}`), then a final `data: [DONE]`. When the
request fails at any point, the stream carries a single `{"error": "..."}` event that
nothing follows. The conversation is kept only in the browser's `localStorage`;
nothing is written to the database.
