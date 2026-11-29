import { useEffect, useState } from "react";
import { api, type GenerationInput } from "../api";
import type { GenerationRecord, InputImage, PairSummary, TemplateDetail, TemplateSummary } from "../types";
import JobCard from "../components/JobCard";

export default function GenerateView() {
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [templateId, setTemplateId] = useState<number | null>(null);
  const [detail, setDetail] = useState<TemplateDetail | null>(null);
  const [pairs, setPairs] = useState<PairSummary[]>([]);
  const [pairId, setPairId] = useState<number | null>(null);
  const [pairVersionId, setPairVersionId] = useState<number | null>(null);
  const [positive, setPositive] = useState("");
  const [negative, setNegative] = useState("");
  const [idea, setIdea] = useState("");
  const [inputImage, setInputImage] = useState<InputImage | null>(null);
  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [jobId, setJobId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.listTemplates().then(setTemplates).catch((e) => setMessage(String(e)));
    api.listPairs().then(setPairs).catch(() => {});
  }, []);

  useEffect(() => {
    if (templateId == null) {
      setDetail(null);
      return;
    }
    api
      .getTemplate(templateId)
      .then((d) => {
        setDetail(d);
        setParamValues({});
        setInputImage(null);
      })
      .catch((e) => setMessage(String(e)));
  }, [templateId]);

  useEffect(() => {
    if (pairId == null) {
      setPairVersionId(null);
      return;
    }
    api
      .getPair(pairId)
      .then((p) => {
        setPositive(p.current.positive);
        setNegative(p.current.negative);
        setPairVersionId(p.current.version_id); // row id — provenance, not version_no
      })
      .catch((e) => setMessage(String(e)));
  }, [pairId]);

  function coerce(value: string, type: string): unknown {
    if (type === "int") return Math.trunc(Number(value));
    if (type === "float") return Number(value);
    return value;
  }

  async function submit() {
    if (!detail) return;
    setMessage("");
    setBusy(true);
    try {
      const params: Record<string, unknown> = {};
      for (const [name, raw] of Object.entries(paramValues)) {
        if (name === "seed" && raw.trim() === "") continue; // blank seed = randomize
        const p = detail.slot_map.params[name];
        if (raw.trim() !== "") params[name] = coerce(raw, p?.type ?? "str");
      }
      const body: GenerationInput = {
        template_id: detail.id,
        pair_version_id: pairVersionId,
        positive,
        negative,
        input_image_id: inputImage?.id ?? null,
        params,
      };
      const job: GenerationRecord = await api.createGeneration(body);
      setJobId(job.id);
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }

  const ready = detail && positive.trim() !== "" && !busy;

  return (
    <div>
      <h2>Generate</h2>
      <div className="card">
        <label>
          Workflow template
          <select value={templateId ?? ""} onChange={(e) => setTemplateId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">choose a template…</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                #{t.id} {t.name}
              </option>
            ))}
          </select>
        </label>
        {templates.length === 0 && (
          <p className="muted">
            No templates yet — import a workflow in the Templates tab (Export (API) in ComfyUI's menu) and it will show up here.
          </p>
        )}

        {detail && detail.inpaint_shaped && (
          <p className="err">This template is inpaint-shaped — not runnable in v1.</p>
        )}

        {detail && (
          <>
            <label>
              Prompt pair from library
              <select value={pairId ?? ""} onChange={(e) => setPairId(e.target.value ? Number(e.target.value) : null)}>
                <option value="">— none (edit below) —</option>
                {pairs.map((p) => (
                  <option key={p.id} value={p.id}>
                    #{p.id} {p.title} (v{p.current.version_no})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Idea → LLM draft
              <input value={idea} placeholder="optional: describe the idea, then expand" onChange={(e) => setIdea(e.target.value)} />
            </label>
            <button
              onClick={async () => {
                setMessage("");
                try {
                  const p = await api.expand(idea);
                  setPositive(p.positive);
                  setNegative(p.negative);
                  setPairId(null);
                } catch (e) {
                  setMessage(String(e));
                }
              }}
              disabled={!idea}
            >
              Expand idea
            </button>

            <label>
              Positive prompt
              <textarea value={positive} onChange={(e) => setPositive(e.target.value)} />
            </label>
            <label>
              Negative prompt
              <textarea value={negative} onChange={(e) => setNegative(e.target.value)} />
            </label>

            {detail.slot_map.image && (
              <label>
                Input image (this workflow takes one)
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      setInputImage(await api.uploadImage(f));
                      setMessage(`Uploaded ${f.name}`);
                    } catch (err) {
                      setMessage(String(err));
                    }
                  }}
                />
              </label>
            )}
            {inputImage && <p className="muted">Using {inputImage.filename} ({inputImage.comfy_name})</p>}

            <h4>Parameters</h4>
            {Object.keys(detail.slot_map.params).length === 0 && <p className="muted">None exposed for this template.</p>}
            {Object.entries(detail.slot_map.params).map(([name, p]) => (
              <label key={name}>
                {name} <span className="muted">({p.type} @ node {p.node}.{p.input})</span>
                <input
                  value={paramValues[name] ?? ""}
                  placeholder={name === "seed" ? "blank = randomize" : `default: ${String(p.default ?? "")}`}
                  onChange={(e) => setParamValues({ ...paramValues, [name]: e.target.value })}
                />
              </label>
            ))}

            <button onClick={submit} disabled={!ready}>
              {busy ? "Submitting…" : "Generate"}
            </button>
          </>
        )}
        {message && <p className="err">{message}</p>}
      </div>

      {jobId != null && <JobCard generationId={jobId} />}
    </div>
  );
}
