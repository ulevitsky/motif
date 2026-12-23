export interface LLMStatus {
  state: "gpu" | "cpu" | "offline" | "unknown";
  detail: string;
}

export interface LLMSettings {
  base_url: string;
  model: string;
  api_key_set: boolean;
  name?: string;
  response_format?: EnhancementProvider["response_format"];
  supported_parameters?: (keyof InferenceParameters)[];
  token_parameter?: EnhancementProvider["token_parameter"];
}

export interface Settings {
  comfyui_url: string;
  llm: LLMSettings;
  llm_providers?: Record<string, Omit<EnhancementProvider, "id"> & { api_key_set: boolean }>;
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
  enhancement_metadata?: EnhancementMetadata | null;
  version_id: number;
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

export interface ImageModel {
  id: number;
  name: string;
  positive_instructions: string;
  negative_instructions: string;
  notes: string;
  source_url: string;
}

export interface TemplateSummary {
  model_name: string | null;
  model_id: number | null;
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

export type EnhancementMode = "refine" | "expand" | "creative" | "validate";
export type EnhancementTarget = "positive" | "negative" | "both";
export interface InferenceParameters {
  temperature?: number;
  max_output_tokens?: number;
  top_p?: number;
  seed?: number;
}
export interface EnhancementProfile {
  id: string;
  display_name: string;
  description: string;
  version: number;
  system_prompt: string;
  supported_modes: EnhancementMode[];
  default_inference_parameters: Partial<Record<EnhancementMode, InferenceParameters>>;
  target_image_model_family: string;
}
export interface EnhancementProvider {
  id: string;
  name: string;
  base_url: string;
  model: string;
  response_format: "json_schema" | "json_object" | "none";
  supported_parameters: (keyof InferenceParameters)[];
  token_parameter: "max_tokens" | "max_completion_tokens";
}
export interface EnhanceInput {
  positive_prompt: string;
  negative_prompt: string;
  profile_id: string;
  profile_version?: number;
  provider_id: string;
  model?: string;
  mode: EnhancementMode;
  target: EnhancementTarget;
  locked_positive_fragments: string[];
  locked_negative_fragments: string[];
  additional_instructions: string;
  output_language: string;
  inference_parameters: InferenceParameters;
  template_id?: number;
  image_model_id?: number | null;
}
export interface EnhancementResult {
  positive_prompt: string;
  negative_prompt: string;
  changes: string[];
  ambiguities: string[];
  contradictions: string[];
  suggestions: string[];
  recommended_aspect_ratio: string | null;
}
export interface EnhancementReview {
  request: EnhanceInput;
  result: EnhancementResult;
  profile: EnhancementProfile;
  provider: { id: string; name: string; model: string; base_url: string };
  inference_parameters: InferenceParameters;
  input_payload: Record<string, unknown>;
  llm_request?: Record<string, unknown> | null;
  timestamp: string;
}
export type EnhancementMetadata = Record<string, unknown>;
export interface AcceptEnhancement {
  review: EnhancementReview;
  accept_positive: boolean;
  accept_negative: boolean;
  edited_positive?: string;
  edited_negative?: string;
}
export interface AcceptedEnhancement {
  positive_prompt: string;
  negative_prompt: string;
  enhancement_metadata: EnhancementMetadata;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}
