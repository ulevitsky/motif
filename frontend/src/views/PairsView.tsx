import { Textarea } from "../components/ui/textarea";
import { Input } from "../components/ui/input";
import { Button } from "../components/ui/button";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { PairDetail, PairSummary, EnhancementMetadata } from "../types";

import EnhancementPanel from "../components/EnhancementPanel";
import ModelSelect from "../components/ModelSelect";

type Origin = "manual" | "llm_expand" | "llm_refine" | "llm_enhance";

export default function PairsView() {
  const [modelId, setModelId] = useState<number | null>(null);
  const [pairs, setPairs] = useState<PairSummary[]>([]);
  const [selected, setSelected] = useState<PairDetail | null>(null);
  const [title, setTitle] = useState("");
  const [positive, setPositive] = useState("");
  const [negative, setNegative] = useState("");
  const [origin, setOrigin] = useState<Origin>("manual");
  const [enhancementMetadata, setEnhancementMetadata] = useState<EnhancementMetadata | null>(null);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");

  const loadPairs = useCallback(async () => {
    setPairs(await api.listPairs());
  }, []);

  useEffect(() => {
    loadPairs().catch((e) => setMessage(String(e)));
  }, [loadPairs]);

  async function openPair(id: number) {
    return api
      .getPair(id)
      .then((p) => {
        setSelected(p);
        setTitle(p.title);
        setPositive(p.current.positive);
        setNegative(p.current.negative);
        setOrigin("manual");
        setEnhancementMetadata(null);
        setNote("");
        setMessage("");
      })
      .catch((e) => setMessage(String(e)));
  }

  async function saveToLibrary() {
    setMessage("");
    try {
      const detail = await api.createPair({ title, positive, negative, origin, enhancement_metadata: enhancementMetadata });
      setSelected(detail);
      setTitle(detail.title);
      await loadPairs();
      setMessage(`Saved as pair #${detail.id}`);
    } catch (e) {
      setMessage(String(e));
    }
  }

  async function saveNewVersion() {
    if (!selected) return;
    setMessage("");
    try {
      await api.addVersion(selected.id, { positive, negative, note, origin, enhancement_metadata: enhancementMetadata });
      await openPair(selected.id);
      await loadPairs();
      setMessage("Saved as new version");
    } catch (e) {
      setMessage(String(e));
    }
  }

  return (
    <div>
      <h2>Prompt pairs</h2>
      <div className="card">
        <ModelSelect value={modelId} onChange={setModelId} />
        <label>
          Positive prompt
          <Textarea value={positive} onChange={(e) => setPositive(e.target.value)} />
        </label>
        <label>
          Negative prompt
          <Textarea value={negative} onChange={(e) => setNegative(e.target.value)} />
        </label>
        <EnhancementPanel positive={positive} negative={negative} imageModelId={modelId} onSaved={() => { loadPairs().catch(e => setMessage(String(e))); }}
          onApply={(p, n, metadata) => { setPositive(p); setNegative(n); setEnhancementMetadata(metadata); setOrigin("llm_enhance"); }} />
        <label>
          Title
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          Origin
          <select value={origin} onChange={(e) => setOrigin(e.target.value as Origin)}>
            <option value="manual">manual</option>
            <option value="llm_expand">llm_expand</option>
            <option value="llm_refine">llm_refine</option>
            <option value="llm_enhance">llm_enhance</option>
          </select>
        </label>
        <label>
          Version note
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <Button variant="default" onClick={saveToLibrary} disabled={!title.trim() || !positive.trim()}>Save to library</Button>
        <Button variant="default" onClick={saveNewVersion} disabled={!selected || !positive.trim()}>
          Save as new version
        </Button>
        {message && <p className="muted">{message}</p>}
      </div>

      {selected && (
        <div className="card">
          <h3>
            #{selected.id} — {selected.title}{" "}
            <span className="muted">
              current v{selected.current.version_no}
            </span>
          </h3>
          <table>
            <thead>
              <tr>
                <th>v</th>
                <th>origin</th>
                <th>note</th>
                <th>positive</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {selected.versions.map((v) => (
                <tr key={v.version_no}>
                  <td>{v.version_no}</td>
                  <td>{v.origin}</td>
                  <td>{v.note}{v.enhancement_metadata && <details><summary>Enhancement metadata</summary>
                    <pre className="metadata-json">{JSON.stringify(v.enhancement_metadata, null, 2)}</pre>
                  </details>}</td>
                  <td>{v.positive.length > 60 ? v.positive.slice(0, 60) + "…" : v.positive}</td>
                  <td>
                    <Button
                      onClick={() => {
                        setPositive(v.positive);
                        setNegative(v.negative);
                        setOrigin("manual");
        setEnhancementMetadata(null);
                      }}
                    >
                      Load
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Loading a version copies it into the editor; saving makes it a new version (revert).</p>
        </div>
      )}

      <div className="card">
        <h3>Library</h3>
        {pairs.length === 0 && <p className="muted">No pairs yet.</p>}
        <ul>
          {pairs.map((p) => (
            <li key={p.id}>
              <Button onClick={() => openPair(p.id)}>
                #{p.id} {p.title}
              </Button>{" "}
              <span className="muted">v{p.current.version_no}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
