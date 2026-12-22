import { NativeSelect } from "./ui/native-select";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { useEffect, useState } from "react";
import { api } from "../api";
import type { EnhancementProvider } from "../types";

type Draft = Omit<EnhancementProvider, "id"> & { api_key?: string };
const empty: Draft = { name: "", base_url: "", model: "", response_format: "json_object", supported_parameters: ["temperature", "max_output_tokens"], token_parameter: "max_tokens" };
export default function ProviderSettings() {
  const [providers, setProviders] = useState<EnhancementProvider[]>([]);
  const [id, setId] = useState("default");
  const [draft, setDraft] = useState<Draft>(empty);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.listProviders().then(p => { setProviders(p); if (p[0]) setDraft(p[0]); }).catch(e => setMessage(String(e))); }, []);
  async function save() {
    setBusy(true); setMessage("");
    try {
      if (id === "default") {
        // The main endpoint, model and API key remain in the existing settings form.
        await api.saveSettings({ llm: { name: draft.name, response_format: draft.response_format,
          supported_parameters: draft.supported_parameters, token_parameter: draft.token_parameter } });
      } else {
        const settings = await api.getSettings();
        const others = Object.fromEntries(Object.entries(settings.llm_providers ?? {}).map(([key, value]) => [key, {
          name: value.name, base_url: value.base_url, model: value.model, response_format: value.response_format,
          supported_parameters: value.supported_parameters, token_parameter: value.token_parameter,
        }]));
        await api.saveSettings({ llm_providers: { ...others, [id]: draft } });
      }
      setDraft({ ...draft, api_key: undefined }); setProviders(await api.listProviders()); setMessage("Provider saved");
    } catch (e) { setMessage(String(e)); }
    finally { setBusy(false); }
  }
  return <fieldset disabled={busy}>
    <legend>Enhancement provider capabilities</legend>
    <label>Provider<NativeSelect value={id} onChange={e => {
      setId(e.target.value); const p = providers.find(p => p.id === e.target.value); setDraft(p ?? empty);
    }}>{providers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</NativeSelect></label>
    <Button onClick={() => { setId(crypto.randomUUID()); setDraft({ ...empty, name: "New provider" }); }}>Add another compatible provider</Button>
    <label>Display name<Input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
    {id !== "default" && <>
      <label>Base URL (includes /v1)<Input value={draft.base_url} onChange={e => setDraft({ ...draft, base_url: e.target.value })} /></label>
      <label>Default enhancing model<Input value={draft.model} onChange={e => setDraft({ ...draft, model: e.target.value })} /></label>
      <label>API key (leave blank to keep saved key)<Input type="password" value={draft.api_key ?? ""} onChange={e => setDraft({ ...draft, api_key: e.target.value || undefined })} /></label>
    </>}
    <label>Structured output<NativeSelect value={draft.response_format} onChange={e => setDraft({ ...draft, response_format: e.target.value as Draft["response_format"] })}>
      <option value="json_schema">JSON schema</option><option value="json_object">JSON object</option><option value="none">Prompt-only JSON</option>
    </NativeSelect></label>
    <p>Supported inference parameters</p>
    {(["temperature", "max_output_tokens", "top_p", "seed"] as const).map(key => <label className="inline-choice" key={key}>
      <Input type="checkbox" checked={draft.supported_parameters.includes(key)} onChange={e => setDraft({ ...draft,
        supported_parameters: e.target.checked ? [...draft.supported_parameters, key] : draft.supported_parameters.filter(k => k !== key) })} />{key}
    </label>)}
    <label>Output token parameter<NativeSelect value={draft.token_parameter} onChange={e => setDraft({ ...draft, token_parameter: e.target.value as Draft["token_parameter"] })}>
      <option value="max_tokens">max_tokens</option><option value="max_completion_tokens">max_completion_tokens</option>
    </NativeSelect></label>
    <Button onClick={save}>Save provider configuration</Button>
    {message && <p role="status">{message}</p>}
  </fieldset>;
}
