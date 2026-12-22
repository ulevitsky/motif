import { NativeSelect } from "./ui/native-select";
import { useEffect, useState } from "react";
import { api } from "../api";
import type { ImageModel } from "../types";

export default function ModelSelect({ value, onChange }: { value: number | null; onChange: (id: number | null) => void }) {
  const [models, setModels] = useState<ImageModel[]>([]);
  const [error, setError] = useState("");
  useEffect(() => { api.listModels().then(setModels).catch(e => setError(String(e))); }, []);
  return <label>Image model (optional)
    <NativeSelect value={value ?? ""} onChange={e => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">None — generic prompt guidance</option>
      {models.map(model => <option key={model.id} value={model.id}>{model.name}</option>)}
    </NativeSelect>
    <span className="muted">Prompt enhancement uses this model’s guidance. Manage profiles in Models.</span>
    {error && <span className="err">{error}</span>}
  </label>;
}
