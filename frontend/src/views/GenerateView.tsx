import { ArrowRight, ArrowUpRight, Bookmark, ChevronDown, ImagePlus, ImageIcon, PenLine, SlidersHorizontal, Sparkles, Workflow } from "lucide-react";
import { Link } from "react-router-dom";
import { Card } from "../components/ui/card";
import { Badge } from "../components/ui/badge";
import { Textarea } from "../components/ui/textarea";
import { NativeSelect } from "../components/ui/native-select";
import { Input } from "../components/ui/input";
import { Button } from "../components/ui/button";
import { useEffect, useState } from "react";
import { api, type GenerationInput } from "../api";
import type { GenerationRecord, InputImage, PairDetail, PairSummary, TemplateDetail, TemplateSummary } from "../types";
import type { EnhancementMetadata } from "../types";
import EnhancementPanel from "../components/EnhancementPanel";
import JobCard from "../components/JobCard";

export default function GenerateView() {
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [templateId, setTemplateId] = useState<number | null>(null);
  const [detail, setDetail] = useState<TemplateDetail | null>(null);
  const [pairs, setPairs] = useState<PairSummary[]>([]);
  const [pairId, setPairId] = useState<number | null>(null);
  const [pair, setPair] = useState<PairDetail | null>(null);
  const [versionId, setVersionId] = useState<number | null>(null);
  const [pairVersionId, setPairVersionId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [enhMetadata, setEnhMetadata] = useState<EnhancementMetadata | null>(null);
  const [saving, setSaving] = useState(false);
  const [positive, setPositive] = useState("");
  const [negative, setNegative] = useState("");
  const [inputImage, setInputImage] = useState<InputImage | null>(null);
  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [jobId, setJobId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [loadingTemplate, setLoadingTemplate] = useState(false);
  const [loadingPair, setLoadingPair] = useState(false);

  useEffect(() => {
    api.listTemplates().then(setTemplates).catch((e) => setMessage(String(e)));
    api.listPairs().then(setPairs).catch(() => {});
  }, []);

  useEffect(() => {
    if (templateId == null) {
      setDetail(null);
      setLoadingTemplate(false);
      return;
    }
    setLoadingTemplate(true);
    setDetail(null);
    let active = true;
    api
      .getTemplate(templateId)
      .then((d) => {
        if (!active) return;
        setDetail(d);
        setParamValues({});
        setInputImage(null);
      })
      .catch((e) => { if (active) setMessage(String(e)); })
      .finally(() => { if (active) setLoadingTemplate(false); });
    return () => { active = false; };
  }, [templateId]);

  const loadPairs = () => api.listPairs().then(setPairs);

  function applyPair(p: PairDetail) {
    setPair(p);
    setVersionId(p.current.version_id);
    setPositive(p.current.positive);
    setNegative(p.current.negative);
    setPairVersionId(p.current.version_id); // row id — provenance, not version_no
    setEnhMetadata(null);
  }

  function applyVersion(versionRowId: number) {
    const v = pair?.versions.find(x => x.version_id === versionRowId);
    if (!v) return;
    setVersionId(v.version_id);
    setPositive(v.positive);
    setNegative(v.negative);
    setPairVersionId(v.version_id); // any historical version links into generation provenance
  }

  function coerce(value: string, type: string): unknown {
    if (type === "int") return Math.trunc(Number(value));
    if (type === "float") return Number(value);
    return value;
  }

  useEffect(() => {
    if (pairId == null) {
      setPair(null);
      setVersionId(null);
      setPairVersionId(null);
      setLoadingPair(false);
      return;
    }
    let active = true;
    setLoadingPair(true);
    api
      .getPair(pairId)
      .then((p) => { if (!active) return; applyPair(p); })
      .catch((e) => { if (active) setMessage(String(e)); })
      .finally(() => { if (active) setLoadingPair(false); });
    return () => { active = false; };
  }, [pairId]);

  async function saveToLibrary() {
    if (!title.trim() || !positive.trim()) return;
    setSaving(true); setMessage("");
    try {
      const saved = await api.createPair({ title, positive, negative, origin: enhMetadata ? "llm_enhance" : "manual", enhancement_metadata: enhMetadata });
      setTitle("");
      setPairId(saved.id); // reload selects the new prompt's first version
      await loadPairs();
    } catch (e) { setMessage(String(e)); }
    finally { setSaving(false); }
  }

  async function saveNewVersion() {
    if (!pair || !positive.trim()) return;
    setSaving(true); setMessage("");
    try {
      const saved = await api.addVersion(pair.id, { positive, negative, note, origin: enhMetadata ? "llm_enhance" : "manual", enhancement_metadata: enhMetadata });
      applyPair(saved);
      setNote("");
      await loadPairs();
    } catch (e) { setMessage(String(e)); }
    finally { setSaving(false); }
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

  const ready = detail && !detail.inpaint_shaped && positive.trim() !== "" && !busy && !uploading && !loadingTemplate && !loadingPair;

  const picked = pair?.versions.find(v => v.version_id === versionId);

  return (
    <div className="generate-layout">
      <Card className="prompt-card">
        <div className="panel-heading">
          <div><span className="section-icon"><PenLine size={17} aria-hidden="true" /></span><h2>Prompt composer</h2></div>
        </div>
        <div className="panel-body prompt-fields">
          <div className="library-row">
            <div className="saved-prompt">
              <label htmlFor="saved-prompt">Saved prompt</label>
              <NativeSelect id="saved-prompt" value={pairId ?? ""} onChange={e => { setPairId(e.target.value ? Number(e.target.value) : null); setMessage(""); }}>
                <option value="">Start with a blank prompt</option>
                {pairs.map(p => <option key={p.id} value={p.id}>{p.title} · v{p.current.version_no}</option>)}
              </NativeSelect>
            </div>
            {pair && <div>
              <label htmlFor="saved-version">Saved version</label>
              <NativeSelect id="saved-version" value={versionId ?? ""} onChange={e => applyVersion(Number(e.target.value))}>
                {pair.versions.map(v => <option key={v.version_id} value={v.version_id}>v{v.version_no}{v.note ? ` — ${v.note}` : ""}</option>)}
              </NativeSelect>
            </div>}
          </div>
          {picked && (picked.note || picked.enhancement_metadata) && (
            <div className="version-note">
              {picked.note && <p><strong>v{picked.version_no}</strong> · {picked.note}</p>}
              {picked.enhancement_metadata && <details><summary>Enhancement metadata</summary><pre className="metadata-json">{JSON.stringify(picked.enhancement_metadata, null, 2)}</pre></details>}
            </div>
          )}
          {loadingPair && <p className="muted" role="status">Loading saved prompt…</p>}
          <div>
            <div className="field-heading">
              <label htmlFor="positive-prompt">Positive prompt</label>
              <span>{positive.length} characters</span>
            </div>
            <Textarea id="positive-prompt" className="positive-prompt" readOnly={loadingPair} value={positive} onChange={e => setPositive(e.target.value)} placeholder="Describe the subject, lighting, and mood of the image you want to make…" />
          </div>
          <label>Negative prompt <span className="optional">Optional</span>
            <Textarea className="negative-prompt" readOnly={loadingPair} value={negative} onChange={e => setNegative(e.target.value)} placeholder="Describe what to leave out…" />
          </label>
          <div className="prompt-tools">
            <details className="tool-disclosure">
              <summary><Bookmark size={16} aria-hidden="true" /><span>{pair ? "Save a new version" : "Save to prompt library"}</span><ChevronDown size={16} className="disclosure-chevron" aria-hidden="true" /></summary>
              <div className="library-save">
                {pair ? (
                  <>
                    <label>Version note <span className="optional">Optional</span>
                      <Input value={note} onChange={e => setNote(e.target.value)} placeholder="What changed in this version?" />
                    </label>
                    <Button variant="secondary" onClick={saveNewVersion} disabled={!positive.trim() || saving || loadingPair}>Save version</Button>
                  </>
                ) : (
                  <>
                    <label>Title
                      <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Name this prompt" />
                    </label>
                    <Button variant="secondary" onClick={saveToLibrary} disabled={!title.trim() || !positive.trim() || saving || loadingPair}>Save prompt</Button>
                  </>
                )}
              </div>
            </details>
            <details className="tool-disclosure enhance-disclosure">
              <summary><Sparkles size={16} aria-hidden="true" /><span>Enhance with AI</span><ChevronDown size={16} className="disclosure-chevron" aria-hidden="true" /></summary>
              <EnhancementPanel key={detail?.id ?? "draft"} positive={positive} negative={negative} templateId={detail?.id}
                onSaved={() => { loadPairs().catch(e => setMessage(String(e))); }}
                onApply={(p, n, metadata) => { setPositive(p); setNegative(n); setEnhMetadata(metadata); setPairId(null); setMessage(""); }} />
            </details>
          </div>
        </div>
        {message && <p className="err" role="alert">{message}</p>}
        <div className="generate-action">
          <span>{loadingTemplate || loadingPair ? "Loading studio settings…" : !detail ? <a href="#workflow-template">Select a workflow</a> : !positive.trim() ? "Enter a positive prompt to generate." : ""}</span>
          <Button variant="default" onClick={submit} disabled={!ready}><Sparkles aria-hidden="true" />{busy ? "Queuing…" : "Generate image"}<ArrowRight aria-hidden="true" /></Button>
        </div>
      </Card>

      <div className="generation-column">
        <Card className="output-card">
          <div className="panel-heading">
            <div><span className="section-icon"><ImageIcon size={17} aria-hidden="true" /></span><h2>Image preview</h2></div>
            {jobId != null && <Badge>Job #{jobId}</Badge>}
          </div>
          {jobId != null ? <JobCard key={jobId} generationId={jobId} /> : (
            <div className="output-empty">
              <span className="empty-art"><ImageIcon size={25} strokeWidth={1.4} aria-hidden="true" /></span>
              <h3>No image yet</h3>
              <p>Generated images will appear here.</p>
            </div>
          )}
        </Card>
        <Card className="config-card">
          <div className="panel-heading">
            <div><span className="section-icon"><Workflow size={17} aria-hidden="true" /></span><h2>Workflow</h2></div>
          </div>
          <div className="panel-body">
            <div className="workflow-field">
              <label htmlFor="workflow-template">Workflow template</label>
              <NativeSelect id="workflow-template" disabled={uploading} aria-busy={loadingTemplate} value={templateId ?? ""} onChange={e => { setTemplateId(e.target.value ? Number(e.target.value) : null); setMessage(""); }}>
                <option value="">Select a workflow</option>
                {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </NativeSelect>
            </div>
            {loadingTemplate && <p className="muted" role="status">Loading workflow settings…</p>}
            {templates.length === 0 && (
              <Button asChild variant="ghost" size="sm"><Link to="/templates">Import a ComfyUI workflow <ArrowUpRight aria-hidden="true" /></Link></Button>
            )}
            {detail && <>
              <p className="muted">Model guidance · {detail.model_name ?? "Generic"}</p>
              {detail.inpaint_shaped && <p className="err" role="alert">This workflow requires inpainting, which is not supported yet.</p>}
              <div className="parameter-section">
                <h3><SlidersHorizontal size={15} aria-hidden="true" /> Generation settings</h3>
                {Object.keys(detail.slot_map.params).length === 0 && <p className="muted">This workflow uses its defaults. Expose additional parameters in Workflows.</p>}
                <div className="parameter-grid">
                  {Object.entries(detail.slot_map.params).map(([name, p]) => <label key={name}>{name.replaceAll("_", " ")}
                    <Input type={p.type === "int" || p.type === "float" ? "number" : "text"} step={p.type === "float" ? "any" : "1"} value={paramValues[name] ?? ""} placeholder={name === "seed" ? "Random" : String(p.default ?? "Default")} onChange={e => setParamValues({ ...paramValues, [name]: e.target.value })} />
                  </label>)}
                </div>
                {detail.slot_map.image && <label className="upload-field"><ImagePlus size={16} aria-hidden="true" /> Input image
                  <Input type="file" accept="image/*" disabled={uploading} onChange={async e => {
                    const file = e.target.files?.[0]; if (!file) return;
                    setUploading(true); setInputImage(null);
                    try { setInputImage(await api.uploadImage(file)); } catch (error) { setMessage(String(error)); }
                    finally { setUploading(false); }
                  }} />
                  {uploading ? <span role="status">Uploading…</span> : inputImage && <span className="ok">{inputImage.filename}</span>}
                </label>}
              </div>
            </>}
          </div>
        </Card>
      </div>
    </div>
  );
}
