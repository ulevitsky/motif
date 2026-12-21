import { Aperture, ArrowUpRight, ImagePlus, ImageIcon, Settings2, Sparkles, Workflow } from "lucide-react";
import { Link } from "react-router-dom";
import { Card } from "../components/ui/card";
import { Badge } from "../components/ui/badge";
import { Textarea } from "../components/ui/textarea";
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
      setMessage(`Saved “${saved.title}” to your library.`);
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
      setMessage(`Saved as version ${saved.current.version_no}.`);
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
      <div className="composer-column">
        <Card className="prompt-card">
          <div className="panel-heading"><div><span className="section-icon"><Sparkles size={17} /></span><h2>Prompt studio</h2></div><Badge>Text to image</Badge></div>
          <div className="panel-body">
            <div className="library-row">
              <label>Saved prompt <span className="optional">Optional</span>
                <select value={pairId ?? ""} onChange={(e) => { setPairId(e.target.value ? Number(e.target.value) : null); setMessage(""); }}>
                  <option value="">Start fresh or choose from your library</option>
                  {pairs.map(p => <option key={p.id} value={p.id}>{p.title} · v{p.current.version_no}</option>)}
                </select>
              </label>
              {pair && <label>Version
                <select aria-label="Saved version" value={versionId ?? ""} onChange={e => applyVersion(Number(e.target.value))}>
                  {pair.versions.map(v => <option key={v.version_id} value={v.version_id}>v{v.version_no}{v.note ? ` — ${v.note}` : ""}</option>)}
                </select>
              </label>}
            </div>
            {picked && (picked.note || picked.enhancement_metadata) && (
              <div className="version-note">
                {picked.note && <p><strong>v{picked.version_no}</strong> — {picked.note}</p>}
                {picked.enhancement_metadata && <details><summary>Enhancement metadata</summary><pre className="metadata-json">{JSON.stringify(picked.enhancement_metadata, null, 2)}</pre></details>}
              </div>
            )}
            {loadingPair && <p className="muted" role="status">Loading saved prompt…</p>}
            <label className="positive-label">Positive prompt <span className="field-hint">What would you like to see?</span>
              <Textarea className="positive-prompt" readOnly={loadingPair} value={positive} onChange={e => setPositive(e.target.value)} placeholder="A quiet cabin in a misty forest, soft morning light filtering through the trees, cinematic composition…" />
            </label>
            <div className="prompt-caption"><span>Be descriptive. Make it yours.</span><span>{positive.length} characters</span></div>
            <label>Negative prompt <span className="optional">Optional</span>
              <Textarea readOnly={loadingPair} value={negative} onChange={e => setNegative(e.target.value)} placeholder="Things to leave out: blurry, low quality, distorted…" />
            </label>
            <div className="library-save">
              {!pair ? (
                <>
                  <label>Title <span className="optional">For your library</span>
                    <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Name this prompt, e.g. Misty cabin" />
                  </label>
                  <Button variant="secondary" onClick={saveToLibrary} disabled={!title.trim() || !positive.trim() || saving}>Save to library</Button>
                </>
              ) : (
                <>
                  <label>Version note <span className="optional">Optional</span>
                    <Input value={note} onChange={e => setNote(e.target.value)} placeholder="What changed in this version?" />
                  </label>
                  <Button variant="secondary" onClick={saveNewVersion} disabled={!positive.trim() || saving}>Save as new version</Button>
                </>
              )}
            </div>
            <details className="enhance-disclosure"><summary><Sparkles size={16} /><span>Give your prompt a little magic</span><span className="optional">AI enhancement</span></summary>
              <EnhancementPanel key={detail?.id ?? "draft"} positive={positive} negative={negative} templateId={detail?.id}
                onSaved={() => { loadPairs().catch(e => setMessage(String(e))); }}
                onApply={(p, n, metadata) => { setPositive(p); setNegative(n); setEnhMetadata(metadata); setPairId(null); setMessage(""); }} />
            </details>
          </div>
          <div className="generate-action"><span>{!detail ? "Choose a workflow to get started" : !positive.trim() ? "Add a prompt to bring your idea to life" : "Your next idea is ready to take shape"}</span><Button variant="default" onClick={submit} disabled={!ready}><Sparkles size={16} />{busy ? "Queuing…" : "Generate image"}</Button></div>
          {message && <p className="err" role="alert">{message}</p>}
        </Card>
        <Card className="output-card">
          <div className="panel-heading"><div><span className="section-icon"><ImageIcon size={17} /></span><h2>Your creation</h2></div><Badge>{jobId ? `Job #${jobId}` : "Ready when you are"}</Badge></div>
          {jobId != null ? <JobCard key={jobId} generationId={jobId} /> : <div className="output-empty"><div className="empty-art"><div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" /><Aperture size={42} strokeWidth={1} /></div><h3>A space for your imagination</h3><p>Your generated images will appear here.<br />Start with a prompt and see where it takes you.</p><span className="empty-caption"><Sparkles size={12} /> Every great image starts with an idea</span></div>}
        </Card>
      </div>
      <div className="configuration-column">
        <Card className="config-card"><div className="panel-heading"><div><span className="section-icon"><Workflow size={17} /></span><h2>Workflow</h2></div><span className="step-number">01</span></div>
          <div className="panel-body"><label>Workflow template
            <select disabled={uploading} aria-busy={loadingTemplate} value={templateId ?? ""} onChange={e => { setTemplateId(e.target.value ? Number(e.target.value) : null); setMessage(""); }}><option value="">Select a workflow</option>{templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          </label>
          {loadingTemplate && <p className="muted" role="status">Loading workflow settings…</p>}
          {templates.length === 0 ? <div className="setup-note"><Workflow size={20} /><strong>Your workflow, your rules</strong><p>Import a ComfyUI API workflow to connect your favorite models and settings.</p><Link to="/templates">Add your first workflow <ArrowUpRight size={14} /></Link></div> : <p className="muted">{detail ? `Model guidance: ${detail.model_name ?? "Generic"}` : "Choose the workflow that brings your idea to life."}</p>}
          {detail?.inpaint_shaped && <p className="err" role="alert">This workflow requires inpainting, which is not supported yet.</p>}
          </div></Card>
        <Card className="config-card"><div className="panel-heading"><div><span className="section-icon"><Settings2 size={17} /></span><h2>Generation settings</h2></div><span className="step-number">02</span></div>
          <div className="panel-body">
            {!detail && <div className="settings-placeholder"><Settings2 size={24} strokeWidth={1.5} /><p>Select a workflow to configure<br />its generation parameters.</p></div>}
            {detail && Object.keys(detail.slot_map.params).length === 0 && <p className="muted">This workflow uses its default parameters. You can expose more in Workflows.</p>}
            {detail && <div className="parameter-grid">{Object.entries(detail.slot_map.params).map(([name, p]) => <label key={name}>{name.replaceAll("_", " ")}
              <Input type={p.type === "int" || p.type === "float" ? "number" : "text"} step={p.type === "float" ? "any" : "1"} value={paramValues[name] ?? ""} placeholder={name === "seed" ? "Random" : String(p.default ?? "Default")} onChange={e => setParamValues({ ...paramValues, [name]: e.target.value })} />
            </label>)}</div>}
            {detail?.slot_map.image && <label className="upload-field"><ImagePlus size={20} /> Input image<Input type="file" accept="image/*" disabled={uploading} onChange={async e => {
              const file = e.target.files?.[0]; if (!file) return;
              setUploading(true); setInputImage(null);
              try { setInputImage(await api.uploadImage(file)); } catch (error) { setMessage(String(error)); }
              finally { setUploading(false); }
            }} />{uploading ? <span role="status">Uploading…</span> : inputImage && <span className="ok">{inputImage.filename}</span>}</label>}
          </div></Card>
        <div className="creative-tip"><span>✧</span><div><strong>A little creative direction</strong><p>Try adding lighting, mood, and composition to your prompt. The small details make the difference.</p></div></div>
      </div>
    </div>
  );
}
