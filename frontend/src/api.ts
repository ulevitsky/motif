import type {
  APIResult,
  GenerationRecord,
  InputImage,
  LLMPair,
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
  const r = await fetch(`/api${path}`, { ...init, headers });
  if (!r.ok) {
    let detail = r.statusText;
    try {
      const j = await r.json();
      if (j.detail) detail = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
    } catch {
      /* keep statusText */
    }
    throw new Error(detail);
  }
  if (r.status === 204) return undefined as T;
  return r.json() as Promise<T>;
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
  getSettings: () => req<Settings>("/settings"),
  saveSettings: (patch: {
    comfyui_url?: string;
    llm?: Partial<{ base_url: string; api_key: string; model: string }>;
  }) => req<Settings>("/settings", { method: "PUT", body: JSON.stringify(patch) }),
  testComfyUI: () => req<APIResult>("/settings/test-comfyui", { method: "POST" }),
  testLLM: () => req<APIResult>("/settings/test-llm", { method: "POST" }),

  expand: (idea: string) => req<LLMPair>("/expand", { method: "POST", body: JSON.stringify({ idea }) }),
  refine: (positive: string, negative: string, instruction: string) =>
    req<LLMPair>("/refine", { method: "POST", body: JSON.stringify({ positive, negative, instruction }) }),

  listPairs: () => req<PairSummary[]>("/pairs"),
  createPair: (data: { title: string; positive: string; negative: string; origin?: string }) =>
    req<PairDetail>("/pairs", { method: "POST", body: JSON.stringify(data) }),
  getPair: (id: number) => req<PairDetail>(`/pairs/${id}`),
  addVersion: (id: number, data: { positive: string; negative: string; note?: string; origin?: string }) =>
    req<PairDetail>(`/pairs/${id}/versions`, { method: "POST", body: JSON.stringify(data) }),

  listTemplates: () => req<TemplateSummary[]>("/templates"),
  getTemplate: (id: number) => req<TemplateDetail>(`/templates/${id}`),
  importTemplate: (name: string, apiJson: string) =>
    req<TemplateSummary>("/templates", { method: "POST", body: JSON.stringify({ name, api_json: JSON.parse(apiJson) }) }),
  updateTemplate: (id: number, slot_map: SlotMap) =>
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
