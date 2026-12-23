import { trackRequest } from "./lib/activity";
import { readSseEvents } from "./lib/sse";
import type {
  APIResult,
  ChatMessage,
  EnhancementProfile, EnhancementProvider, EnhanceInput, EnhancementReview, AcceptEnhancement, AcceptedEnhancement, EnhancementMetadata,
  ImageModel,
  GenerationRecord,
  InputImage,
  LLMPair,
  LLMStatus,
  PairDetail,
  PairSummary,
  Settings,
  SlotMap,
  TemplateDetail,
  TemplateSummary,
} from "./types";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body && typeof init.body === "string") headers["Content-Type"] = "application/json";
  const finish = trackRequest(path, init?.method ?? "GET");
  try {
    const r = await fetch(`/api${path}`, { ...init, headers });
    if (!r.ok) {
      let detail = r.statusText || `Request failed (${r.status})`;
      try {
        const j = await r.json();
        if (j.detail) detail = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
      } catch { /* keep statusText */ }
      throw new Error(detail);
    }
    const result = r.status === 204 ? undefined : await r.json();
    finish(undefined, result);
    return result as T;
  } catch (error) {
    finish(error instanceof Error ? error.message : String(error));
    throw error;
  }
}

// Chat streams its reply with SSE and reports state in its own thread view,
// so it bypasses req/trackRequest (no save-style toasts).
export async function chat(messages: ChatMessage[], onDelta: (text: string) => void): Promise<void> {
  const r = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
  });
  if (!r.ok) {
    let detail = r.statusText || `Request failed (${r.status})`;
    try {
      const j = await r.json();
      if (j.detail) detail = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
    } catch { /* keep statusText */ }
    throw new Error(detail);
  }
  for await (const event of readSseEvents(r.body!)) {
    if (event.kind === "delta") onDelta(event.text);
    else if (event.kind === "error") throw new Error(event.message);
    else return; // data: [DONE]
  }
  throw new Error("The reply stream ended without a completion signal");
}

export interface GenerationInput {
  template_id: number;
  pair_version_id?: number | null;
  positive: string;
  negative: string;
  input_image_id?: number | null;
  params: Record<string, unknown>;
}

export const api = {
  listProfiles: () => req<EnhancementProfile[]>("/enhancement/profiles"),
  profileVersions: (id: string) => req<EnhancementProfile[]>(`/enhancement/profiles/${id}/versions`),
  importProfile: (profile: EnhancementProfile) => req<EnhancementProfile>("/enhancement/profiles/import", { method: "POST", body: JSON.stringify(profile) }),
  saveProfile: (profile: EnhancementProfile) => req<EnhancementProfile>(`/enhancement/profiles/${profile.id}`, { method: "PUT", body: JSON.stringify(profile) }),
  duplicateProfile: (id: string, version: number) => req<EnhancementProfile>(`/enhancement/profiles/${id}/duplicate?version=${version}`, { method: "POST" }),
  exportProfile: (id: string, version: number) => req<EnhancementProfile>(`/enhancement/profiles/${id}/export?version=${version}`),
  listProviders: () => req<EnhancementProvider[]>("/enhancement/providers"),
  enhance: (input: EnhanceInput) => req<EnhancementReview>("/enhancement/run", { method: "POST", body: JSON.stringify(input) }),
  acceptEnhancement: (input: AcceptEnhancement) => req<AcceptedEnhancement>("/enhancement/accept", { method: "POST", body: JSON.stringify(input) }),
  getSettings: () => req<Settings>("/settings"),
  getLLMStatus: (signal: AbortSignal) => req<LLMStatus>("/settings/llm-status", { signal, cache: "no-store" }),
  saveSettings: (patch: {
    comfyui_url?: string;
    llm?: Partial<{ base_url: string; api_key: string; model: string; name: string; response_format: string; supported_parameters: string[]; token_parameter: string }>;
    llm_providers?: Record<string, Omit<EnhancementProvider, "id"> & { api_key?: string }>;
  }) => req<Settings>("/settings", { method: "PUT", body: JSON.stringify(patch) }),
  testComfyUI: (comfyui_url: string) => req<APIResult>("/settings/test-comfyui", { method: "POST", body: JSON.stringify({ comfyui_url }) }),
  testLLM: (fields: { base_url: string; model: string; api_key?: string }) =>
    req<APIResult>("/settings/test-llm", { method: "POST", body: JSON.stringify(fields) }),

  listModels: () => req<ImageModel[]>("/models"),
  createModel: (data: Omit<ImageModel, "id">) => req<ImageModel>("/models", { method: "POST", body: JSON.stringify(data) }),
  updateModel: (id: number, data: Omit<ImageModel, "id">) => req<ImageModel>(`/models/${id}`, { method: "PUT", body: JSON.stringify(data) }),

  expand: (idea: string, context: { model_id?: number | null; template_id?: number } = {}) => req<LLMPair>("/expand", { method: "POST", body: JSON.stringify({ idea, ...context }) }),
  refine: (positive: string, negative: string, instruction: string, context: { model_id?: number | null; template_id?: number } = {}) =>
    req<LLMPair>("/refine", { method: "POST", body: JSON.stringify({ positive, negative, instruction, ...context }) }),

  listPairs: () => req<PairSummary[]>("/pairs"),
  createPair: (data: { title: string; positive: string; negative: string; origin?: string; enhancement_metadata?: EnhancementMetadata | null }) =>
    req<PairDetail>("/pairs", { method: "POST", body: JSON.stringify(data) }),
  getPair: (id: number) => req<PairDetail>(`/pairs/${id}`),
  addVersion: (id: number, data: { positive: string; negative: string; note?: string; origin?: string; enhancement_metadata?: EnhancementMetadata | null }) =>
    req<PairDetail>(`/pairs/${id}/versions`, { method: "POST", body: JSON.stringify(data) }),

  listTemplates: () => req<TemplateSummary[]>("/templates"),
  getTemplate: (id: number) => req<TemplateDetail>(`/templates/${id}`),
  importTemplate: (name: string, apiJson: string, model_id: number | null = null) =>
    req<TemplateSummary>("/templates", { method: "POST", body: JSON.stringify({ name, api_json: JSON.parse(apiJson), model_id }) }),
  assignTemplateModel: (id: number, model_id: number | null) =>
    req<TemplateSummary>(`/templates/${id}/model`, { method: "PUT", body: JSON.stringify({ model_id }) }),
  updateTemplate: (id: number, slot_map: SlotMap & { model_id?: number | null }) =>
    req<TemplateSummary>(`/templates/${id}/slots`, { method: "PUT", body: JSON.stringify(slot_map) }),
  deleteTemplate: (id: number) => req<void>(`/templates/${id}`, { method: "DELETE" }),
  objectInfo: (cls: string) => req<Record<string, unknown>>(`/templates/object-info/${cls}`),

  uploadImage: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return req<InputImage>("/uploads", { method: "POST", body: fd });
  },
  createGeneration: (body: GenerationInput) =>
    req<GenerationRecord>("/generations", { method: "POST", body: JSON.stringify(body) }),
  listGenerations: (f?: { template_id?: number; pair_id?: number; status?: string }) => {
    const p = new URLSearchParams();
    if (f?.template_id != null) p.set("template_id", String(f.template_id));
    if (f?.pair_id != null) p.set("pair_id", String(f.pair_id));
    if (f?.status) p.set("status", f.status);
    const q = p.toString();
    return req<GenerationRecord[]>(`/generations${q ? `?${q}` : ""}`);
  },
  getGeneration: (id: number) => req<GenerationRecord>(`/generations/${id}`),
  rerunGeneration: (id: number) =>
    req<GenerationRecord>(`/generations/${id}/rerun`, { method: "POST" }),
};
