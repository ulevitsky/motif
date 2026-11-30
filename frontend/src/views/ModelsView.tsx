import { Textarea } from "../components/ui/textarea";
import { Input } from "../components/ui/input";
import { Button } from "../components/ui/button";
import { useEffect, useState } from "react";
import { api } from "../api";
import type { ImageModel } from "../types";

const empty = { name: "", positive_instructions: "", negative_instructions: "", notes: "", source_url: "" };

export default function ModelsView() {
  const [models, setModels] = useState<ImageModel[]>([]);
  const [id, setId] = useState<number | null>(null);
  const [draft, setDraft] = useState(empty);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.listModels().then(setModels).catch(e => setMessage(String(e))); }, []);

  async function save() {
    setBusy(true);
    setMessage("");
    try {
      const saved = id === null ? await api.createModel(draft) : await api.updateModel(id, draft);
      setId(saved.id);
      setDraft(saved);
      setModels(await api.listModels());
      setMessage("Model guidance saved. Assigned workflows will use it on their next enhancement.");
    } catch (e) { setMessage(String(e)); }
    finally { setBusy(false); }
  }

  return <div>
    <h2>Image models</h2>
    <p>Choose a model in a workflow to tailor LLM prompt enhancement. Add your specific checkpoint or edit a starter profile here.</p>
    <div className="card">
      <h3>Model profiles</h3>
      {models.map(model => <Button key={model.id} disabled={busy} onClick={() => {
        setId(model.id); setDraft(model); setMessage("");
      }}>{model.name}</Button>)}
      <Button disabled={busy} onClick={() => { setId(null); setDraft(empty); setMessage(""); }}>Add model</Button>
    </div>
    <div className="card">
      <h3>{id === null ? "Add model" : "Edit model guidance"}</h3>
      <label>Model / checkpoint name
        <Input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. my SDXL checkpoint" />
      </label>
      <label>Positive prompt instructions for the LLM
        <Textarea value={draft.positive_instructions} onChange={e => setDraft({ ...draft, positive_instructions: e.target.value })} />
      </label>
      <label>Negative prompt instructions for the LLM
        <Textarea value={draft.negative_instructions} onChange={e => setDraft({ ...draft, negative_instructions: e.target.value })} />
      </label>
      <label>Notes
        <Textarea value={draft.notes} onChange={e => setDraft({ ...draft, notes: e.target.value })} />
      </label>
      <label>Reference URL
        <Input value={draft.source_url} onChange={e => setDraft({ ...draft, source_url: e.target.value })} />
      </label>
      <p className="muted">Guidance controls prompt wording. Select the matching checkpoint in your ComfyUI workflow.</p>
      <Button variant="default" onClick={save} disabled={busy || !draft.name.trim()}>{busy ? "Saving…" : "Save model"}</Button>
      {message && <p role="status">{message}</p>}
    </div>
  </div>;
}
