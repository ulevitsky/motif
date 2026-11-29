import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { PairDetail, PairSummary } from "../types";

type Origin = "manual" | "llm_expand" | "llm_refine";

export default function PairsView() {
  const [pairs, setPairs] = useState<PairSummary[]>([]);
  const [selected, setSelected] = useState<PairDetail | null>(null);
  const [title, setTitle] = useState("");
  const [positive, setPositive] = useState("");
  const [negative, setNegative] = useState("");
  const [origin, setOrigin] = useState<Origin>("manual");
  const [idea, setIdea] = useState("");
  const [instruction, setInstruction] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");

  const loadPairs = useCallback(async () => {
    setPairs(await api.listPairs());
  }, []);

  useEffect(() => {
    loadPairs().catch((e) => setMessage(String(e)));
  }, [loadPairs]);

  function openPair(id: number) {
    api
      .getPair(id)
      .then((p) => {
        setSelected(p);
        setTitle(p.title);
        setPositive(p.current.positive);
        setNegative(p.current.negative);
        setOrigin("manual");
        setNote("");
        setMessage("");
      })
      .catch((e) => setMessage(String(e)));
  }

  async function runExpand() {
    setMessage("");
    try {
      const p = await api.expand(idea);
      setPositive(p.positive);
      setNegative(p.negative);
      setOrigin("llm_expand");
      setInstruction("");
    } catch (e) {
      setMessage(String(e));
    }
  }

  async function runRefine() {
    setMessage("");
    try {
      const p = await api.refine(positive, negative, instruction);
      setPositive(p.positive);
      setNegative(p.negative);
      setOrigin("llm_refine");
      setInstruction("");
    } catch (e) {
      setMessage(String(e));
    }
  }

  async function saveToLibrary() {
    setMessage("");
    try {
      const detail = await api.createPair({ title, positive, negative, origin });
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
      await api.addVersion(selected.id, { positive, negative, note, origin });
      openPair(selected.id);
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
        <label>
          Idea for the LLM
          <input value={idea} placeholder="a cozy ramen shop at night, anime style" onChange={(e) => setIdea(e.target.value)} />
        </label>
        <button onClick={runExpand} disabled={!idea}>
          Expand idea → prompt pair
        </button>
        <button onClick={runRefine} disabled={!instruction || (!positive && !negative)}>
          Refine current text
        </button>
        <input
          value={instruction}
          placeholder="refine instruction, e.g. 'make it moodier'"
          onChange={(e) => setInstruction(e.target.value)}
          style={{ marginTop: "0.4rem" }}
        />
        <label>
          Positive prompt
          <textarea value={positive} onChange={(e) => setPositive(e.target.value)} />
        </label>
        <label>
          Negative prompt
          <textarea value={negative} onChange={(e) => setNegative(e.target.value)} />
        </label>
        <label>
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          Origin
          <select value={origin} onChange={(e) => setOrigin(e.target.value as Origin)}>
            <option value="manual">manual</option>
            <option value="llm_expand">llm_expand</option>
            <option value="llm_refine">llm_refine</option>
          </select>
        </label>
        <label>
          Version note
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <button onClick={saveToLibrary}>Save to library</button>
        <button onClick={saveNewVersion} disabled={!selected}>
          Save as new version
        </button>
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
                  <td>{v.note}</td>
                  <td>{v.positive.length > 60 ? v.positive.slice(0, 60) + "…" : v.positive}</td>
                  <td>
                    <button
                      onClick={() => {
                        setPositive(v.positive);
                        setNegative(v.negative);
                        setOrigin("manual");
                      }}
                    >
                      Load
                    </button>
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
              <button onClick={() => openPair(p.id)}>
                #{p.id} {p.title}
              </button>{" "}
              <span className="muted">v{p.current.version_no}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
