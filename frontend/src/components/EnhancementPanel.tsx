import { NativeSelect } from "./ui/native-select";
import { Textarea } from "./ui/textarea";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { acceptanceEdits, canAccept, lockedFragments, preservesLocks, selectPrompts, textDiff } from "../enhancement";
import type { EnhancementMode, EnhancementTarget, EnhancementProfile, EnhancementProvider, EnhancementReview, EnhancementMetadata, InferenceParameters } from "../types";

type Props = {
  positive: string;
  negative: string;
  templateId?: number;
  imageModelId?: number | null;
  onApply: (positive: string, negative: string, metadata: EnhancementMetadata) => void;
  onSaved?: () => void;
};

export default function EnhancementPanel({ positive, negative, templateId, imageModelId, onApply, onSaved }: Props) {
  const [profiles, setProfiles] = useState<EnhancementProfile[]>([]);
  const [providers, setProviders] = useState<EnhancementProvider[]>([]);
  const [profileId, setProfileId] = useState("qwen-image");
  const [providerId, setProviderId] = useState("default");
  const [model, setModel] = useState("");
  const [mode, setMode] = useState<EnhancementMode>("refine");
  const [target, setTarget] = useState<EnhancementTarget>("both");
  const [parameters, setParameters] = useState<InferenceParameters>({});
  const [instructions, setInstructions] = useState("");
  const [language, setLanguage] = useState("English");
  const [positiveLocks, setPositiveLocks] = useState("");
  const [negativeLocks, setNegativeLocks] = useState("");
  const [review, setReview] = useState<EnhancementReview | null>(null);
  const [edited, setEdited] = useState({ positive: "", negative: "" });
  const [expected, setExpected] = useState({ positive, negative });
  const latestPrompts = useRef({ positive, negative });
  const active = useRef(true);
  useEffect(() => { latestPrompts.current = { positive, negative }; }, [positive, negative]);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [appliedEdits, setAppliedEdits] = useState({ positive: "", negative: "" });
  const [accepted, setAccepted] = useState({ positive: false, negative: false });
  const [include, setInclude] = useState({ positive: true, negative: true });
  const [variantName, setVariantName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    Promise.all([api.listProfiles(), api.listProviders()]).then(([p, providers]) => {
      setProfiles(p); setProviders(providers); setModel(providers[0]?.model ?? "");
    }).catch(e => setError(String(e)));
  }, []);
  const profile = profiles.find(p => p.id === profileId);
  const provider = providers.find(p => p.id === providerId);
  const defaults = profile?.default_inference_parameters[mode] ?? {};
  const stale = review !== null && (positive !== expected.positive || negative !== expected.negative);
  const locksValid = {
    positive: !review || preservesLocks(review.request.positive_prompt, edited.positive, review.request.locked_positive_fragments),
    negative: !review || preservesLocks(review.request.negative_prompt, edited.negative, review.request.locked_negative_fragments),
  };

  async function run(regenerate = false) {
    if (!profile) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const request = regenerate && review ? review.request : {
        positive_prompt: positive, negative_prompt: negative, profile_id: profile.id, profile_version: profile.version,
        provider_id: providerId, model, mode, target, locked_positive_fragments: lockedFragments(positiveLocks),
        locked_negative_fragments: lockedFragments(negativeLocks), additional_instructions: instructions,
        output_language: language, inference_parameters: { ...defaults, ...parameters },
        template_id: templateId, image_model_id: imageModelId,
      };
      const next = await api.enhance(request);
      if (!active.current) return;
      setReview(next); setEdited({ positive: next.result.positive_prompt, negative: next.result.negative_prompt });
      setExpected({ positive: request.positive_prompt, negative: request.negative_prompt });
      setAccepted({ positive: false, negative: false });
      setAppliedEdits({ positive: request.positive_prompt, negative: request.negative_prompt });
      setInclude({ positive: canAccept(request.mode, request.target, "positive"), negative: canAccept(request.mode, request.target, "negative") });
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function apply(side: "positive" | "negative") {
    if (!review || stale) return;
    setBusy(true); setError("");
    const nextAccepted = { ...accepted, [side]: true };
    const editorAtAcceptance = { positive, negative };
    const chosenEdits = acceptanceEdits(side, edited, appliedEdits);
    try {
      const result = await api.acceptEnhancement({ review, accept_positive: nextAccepted.positive, accept_negative: nextAccepted.negative,
        edited_positive: chosenEdits.positive, edited_negative: chosenEdits.negative });
      if (!active.current) return;
      if (latestPrompts.current.positive !== editorAtAcceptance.positive || latestPrompts.current.negative !== editorAtAcceptance.negative)
        throw new Error("The editor changed while accepting. Your edits were preserved; run Enhance again.");
      setAccepted(nextAccepted);
      setAppliedEdits({ positive: result.positive_prompt, negative: result.negative_prompt });
      const applied = selectPrompts({ positive: review.request.positive_prompt, negative: review.request.negative_prompt },
        { positive: result.positive_prompt, negative: result.negative_prompt }, nextAccepted.positive, nextAccepted.negative);
      setExpected(applied);
      onApply(applied.positive, applied.negative, result.enhancement_metadata);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function saveVariant() {
    if (!review) return;
    setBusy(true); setError("");
    try {
      const result = await api.acceptEnhancement({ review, accept_positive: include.positive, accept_negative: include.negative,
        edited_positive: edited.positive, edited_negative: edited.negative });
      await api.createPair({ title: variantName, positive: result.positive_prompt, negative: result.negative_prompt,
        origin: "llm_enhance", enhancement_metadata: result.enhancement_metadata });
      setNotice(`Saved variant “${variantName}” in the prompt library.`); onSaved?.();
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  return <section className="card" aria-label="Prompt enhancement">
    <h3>Enhance prompts</h3>
    <div className="enhancement-grid">
      <label>Enhancement profile<NativeSelect value={profileId} onChange={e => {
        const p = profiles.find(p => p.id === e.target.value); setProfileId(e.target.value); setParameters({});
        if (p && !p.supported_modes.includes(mode)) setMode(p.supported_modes[0]);
      }}>{profiles.map(p => <option key={p.id} value={p.id}>{p.display_name} · v{p.version}</option>)}</NativeSelect></label>
      <label>LLM provider<NativeSelect value={providerId} onChange={e => {
        setProviderId(e.target.value); setModel(providers.find(p => p.id === e.target.value)?.model ?? ""); setParameters({});
      }}>{providers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</NativeSelect></label>
      <label>Enhancing LLM model<Input value={model} onChange={e => setModel(e.target.value)} /></label>
      <label>Mode<NativeSelect value={mode} onChange={e => { setMode(e.target.value as EnhancementMode); setParameters({}); }}>
        {(profile?.supported_modes ?? []).map(m => <option key={m} value={m}>{m}</option>)}
      </NativeSelect></label>
      <label>Target prompts<NativeSelect value={target} onChange={e => setTarget(e.target.value as EnhancementTarget)}>
        <option value="both">Both prompts</option><option value="positive">Positive only</option><option value="negative">Negative only</option>
      </NativeSelect></label>
      <label>Output language<Input value={language} onChange={e => setLanguage(e.target.value)} /></label>
    </div>
    {profile && <p className="muted">{profile.description}</p>}
    <label>Additional instructions (optional)<Textarea value={instructions} onChange={e => setInstructions(e.target.value)} /></label>
    <details><summary>Locked fragments and inference settings</summary>
      <p>Enter exact fragments, one per line. Locked text must already appear in the corresponding prompt.</p>
      <label>Locked positive fragments<Textarea value={positiveLocks} onChange={e => setPositiveLocks(e.target.value)} /></label>
      <label>Locked negative fragments<Textarea value={negativeLocks} onChange={e => setNegativeLocks(e.target.value)} /></label>
      <div className="enhancement-grid">{(["temperature", "max_output_tokens", "top_p", "seed"] as const).map(key =>
        <label key={key}>{key.replaceAll("_", " ")}
          <Input type="number" step={key === "temperature" || key === "top_p" ? "0.1" : "1"}
            disabled={!provider?.supported_parameters.includes(key)} value={parameters[key] ?? defaults[key] ?? ""}
            onChange={e => setParameters({ ...parameters, [key]: e.target.value === "" ? undefined : Number(e.target.value) })} />
          {!provider?.supported_parameters.includes(key) && <span className="muted">Not supported by this provider</span>}
        </label>)}</div>
    </details>
    <Button onClick={() => run()} disabled={busy || !profile || !model.trim() || (!positive && !negative)}>{busy ? "Working…" : "Enhance"}</Button>
    {error && <p className="err" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {review && <div aria-label="Enhancement review">
      <h3>Review · {review.profile.display_name} v{review.profile.version} · {review.request.mode}</h3>
      <p className="muted">{review.provider.name} / {review.provider.model} · {review.timestamp}</p>
      {review.llm_request && <details aria-label="Request sent to the model">
        <summary>Request sent to the model (JSON)</summary>
        <pre className="prompt-diff">{JSON.stringify(review.llm_request, null, 2)}</pre>
      </details>}
      {stale && <p className="err">The editor changed after this request. Run Enhance again before accepting. You can still save this review as a separate variant.</p>}
      {(!locksValid.positive || !locksValid.negative) && <p className="err">An edited result changed a locked fragment. Restore it before accepting or saving.</p>}
      {(["positive", "negative"] as const).map(side => <div key={side}>
        <h4>{side === "positive" ? "Positive" : "Negative"} prompt</h4>
        <label>Original<Textarea readOnly value={review.request[`${side}_prompt`]} /></label>
        <label>Enhanced (editable)<Textarea value={edited[side]} readOnly={!canAccept(review.request.mode, review.request.target, side)}
          onChange={e => setEdited({ ...edited, [side]: e.target.value })} /></label>
        <div className="prompt-diff" aria-label={`${side} textual differences`}>{textDiff(review.request[`${side}_prompt`], edited[side]).map((part, i) =>
          part.kind === "add" ? <ins key={i}>{part.text}</ins> : part.kind === "remove" ? <del key={i}>{part.text}</del> : <span key={i}>{part.text}</span>)}</div>
        <Button onClick={() => apply(side)} disabled={busy || stale || !locksValid[side] || !canAccept(review.request.mode, review.request.target, side)}>
          {accepted[side] ? `Accept ${side} again` : `Accept ${side}`}</Button>
        <label className="inline-choice"><Input type="checkbox" checked={include[side]} disabled={!canAccept(review.request.mode, review.request.target, side)}
          onChange={e => setInclude({ ...include, [side]: e.target.checked })} />Include enhanced {side} in named variant</label>
      </div>)}
      {(["changes", "ambiguities", "contradictions", "suggestions"] as const).map(key => <div key={key}>
        <h4>{key[0].toUpperCase() + key.slice(1)}</h4>
        {review.result[key].length ? <ul>{review.result[key].map((item, i) => <li key={i}>{item}</li>)}</ul> : <p className="muted">None reported.</p>}
      </div>)}
      {review.result.recommended_aspect_ratio && <p>Recommended aspect ratio: <strong>{review.result.recommended_aspect_ratio}</strong>. Generation settings are unchanged.</p>}
      <Button onClick={() => { setReview(null); setNotice("Review dismissed. Accepted changes remain in the editor."); }} disabled={busy}>Reject remaining changes</Button>
      <Button onClick={() => run(true)} disabled={busy || accepted.positive || accepted.negative || stale}>Regenerate result</Button>
      <label>Named prompt variant<Input value={variantName} onChange={e => setVariantName(e.target.value)} /></label>
      <Button onClick={saveVariant} disabled={busy || (include.positive && !locksValid.positive) || (include.negative && !locksValid.negative) || !variantName.trim()}>Save as named variant</Button>
    </div>}
  </section>;
}
