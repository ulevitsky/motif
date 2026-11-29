export interface LLMSettings {
  base_url: string;
  model: string;
  api_key_set: boolean;
}

export interface Settings {
  comfyui_url: string;
  llm: LLMSettings;
}

export interface APIResult {
  ok: boolean;
  detail: string;
}

export interface LLMPair {
  positive: string;
  negative: string;
}

export interface PairVersion {
  version_no: number;
  positive: string;
  negative: string;
  origin: string;
  note: string;
  created_at: string;
}

export interface PairCurrent {
  version_no: number;
  version_id: number;
  positive: string;
  negative: string;
}

export interface PairSummary {
  id: number;
  title: string;
  created_at: string;
  current: PairCurrent;
}

export interface PairDetail {
  id: number;
  title: string;
  versions: PairVersion[];
  current: PairCurrent;
}

export interface TemplateParam {
  node: string;
  input: string;
  type: string;
  default: unknown;
}

export interface SlotMap {
  positive: string[];
  negative: string[];
  image: string | null;
  params: Record<string, TemplateParam>;
}

export interface TemplateSummary {
  id: number;
  name: string;
  slot_map: SlotMap;
  candidates: string[];
  inpaint_shaped: boolean;
  validated: boolean;
}

export interface TemplateDetail extends TemplateSummary {
  api_json: unknown;
}

export interface ImageMeta {
  id: number;
  url: string;
  meta: Record<string, unknown>;
}

export interface GenerationRecord {
  id: number;
  status: string;
  created_at: string;
  finished_at: string | null;
  positive: string;
  negative: string;
  pair_version_id: number | null;
  template_id: number | null;
  template_name: string | null;
  error: string | null;
  params: Record<string, unknown>;
  seed: number | null;
  images: ImageMeta[];
}

export interface InputImage {
  id: number;
  filename: string;
  comfy_name: string;
}
