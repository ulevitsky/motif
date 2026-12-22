import { Card } from "../components/ui/card";
import { NativeSelect } from "../components/ui/native-select";
import { Textarea } from "../components/ui/textarea";
import { Input } from "../components/ui/input";
import { Button } from "../components/ui/button";
import { useEffect, useState } from "react";
import { api } from "../api";
import type { EnhancementProfile, EnhancementMode } from "../types";

export default function ProfilesView() {
  const [profiles, setProfiles] = useState<EnhancementProfile[]>([]);
  const [draft, setDraft] = useState<EnhancementProfile | null>(null);
  const [versions, setVersions] = useState<EnhancementProfile[]>([]);
  const [defaults, setDefaults] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.listProfiles().then(setProfiles).catch(e => setMessage(String(e))); }, []);
  function select(profile: EnhancementProfile) {
    setDraft(profile); setDefaults(JSON.stringify(profile.default_inference_parameters, null, 2));
  }
  async function open(profile: EnhancementProfile) {
    select(profile);
    try { setVersions(await api.profileVersions(profile.id)); } catch (e) { setMessage(String(e)); }
  }
  async function perform(action: () => Promise<EnhancementProfile>) {
    setBusy(true); setMessage("");
    try { const result = await action(); await open(result); setProfiles(await api.listProfiles()); setMessage(`Saved ${result.display_name} v${result.version}`); }
    catch (e) { setMessage(String(e)); }
    finally { setBusy(false); }
  }
  async function download() {
    if (!draft) return;
    setBusy(true);
    try {
      const profile = await api.exportProfile(draft.id, draft.version);
      const url = URL.createObjectURL(new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" }));
      const link = document.createElement("a"); link.href = url; link.download = `${profile.id}-v${profile.version}.json`; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setMessage(String(e)); }
    finally { setBusy(false); }
  }
  return <div>
    <p>Profiles define how prompts are enhanced, independently of the LLM provider. Saving an edit creates a new version and preserves earlier versions.</p>
    <Card className="card">
      {profiles.map(p => <Button key={p.id} disabled={busy} onClick={() => open(p)}>{p.display_name} · v{p.version}</Button>)}
      <label>Import profile JSON<Input type="file" accept=".json,application/json" disabled={busy} onChange={e => {
        const file = e.target.files?.[0]; if (file) perform(async () => api.importProfile(JSON.parse(await file.text())));
        e.target.value = "";
      }} /></label>
    </Card>
    {draft && <fieldset disabled={busy} className="card">
      <legend>{draft.display_name}</legend>
      <p>ID: {draft.id}</p>
      <label>Version<NativeSelect value={draft.version} onChange={e => { const p = versions.find(p => p.version === Number(e.target.value)); if (p) select(p); }}>
        {versions.map(p => <option key={p.version} value={p.version}>v{p.version}</option>)}
      </NativeSelect></label>
      <label>Display name<Input value={draft.display_name} onChange={e => setDraft({ ...draft, display_name: e.target.value })} /></label>
      <label>Description<Textarea value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} /></label>
      <label>Target image model family<Input value={draft.target_image_model_family} onChange={e => setDraft({ ...draft, target_image_model_family: e.target.value })} /></label>
      <label>System prompt<Textarea className="system-prompt" value={draft.system_prompt} onChange={e => setDraft({ ...draft, system_prompt: e.target.value })} /></label>
      <p>Supported modes</p>
      {(["refine", "expand", "creative", "validate"] as EnhancementMode[]).map(mode => <label className="inline-choice" key={mode}>
        <Input type="checkbox" checked={draft.supported_modes.includes(mode)} onChange={e => setDraft({ ...draft,
          supported_modes: e.target.checked ? [...draft.supported_modes, mode] : draft.supported_modes.filter(m => m !== mode) })} />{mode}
      </label>)}
      <label>Default inference parameters by mode (JSON)<Textarea value={defaults} onChange={e => setDefaults(e.target.value)} /></label>
      <Button onClick={() => perform(async () => api.saveProfile({ ...draft, default_inference_parameters: JSON.parse(defaults) }))}>Save new version</Button>
      <Button onClick={() => perform(() => api.duplicateProfile(draft.id, draft.version))}>Duplicate saved version</Button>
      <Button onClick={download}>Export saved version</Button>
      <p className="muted">Export and Duplicate use the selected saved version. Save edits first to include them.</p>
    </fieldset>}
    {message && <p role="status">{message}</p>}
  </div>;
}
