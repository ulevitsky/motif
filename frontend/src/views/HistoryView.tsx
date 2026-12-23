import { NativeSelect } from "../components/ui/native-select";
import { Button } from "../components/ui/button";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { GenerationRecord, PairSummary, TemplateSummary } from "../types";
import JobCard from "../components/JobCard";

const STATUSES = ["queued", "running", "done", "error", "lost"];

export default function HistoryView({ visibility }: { visibility: "active" | "visible" | "hidden" }) {
  const [generations, setGenerations] = useState<GenerationRecord[]>([]);
  const [pairs, setPairs] = useState<PairSummary[]>([]);
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [pairId, setPairId] = useState<number | null>(null);
  const [templateId, setTemplateId] = useState<number | null>(null);
  const [status, setStatus] = useState<string>("");
  const [selected, setSelected] = useState<GenerationRecord | null>(null);
  const [rerunJob, setRerunJob] = useState<number | null>(null);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      const list = await api.listGenerations({
        pair_id: pairId ?? undefined,
        template_id: templateId ?? undefined,
        status: status || undefined,
      });
      setGenerations(list);
      if (selected) {
        const match = list.find((g) => g.id === selected.id);
        setSelected(match ?? null);
      }
    } catch (e) {
      setMessage(String(e));
    }
    // selected deliberately excluded: refresh picks the newest copy instead
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairId, templateId, status]);

  useEffect(() => {
    if (visibility !== "hidden") void load();
  }, [visibility, load]);

  useEffect(() => {
    if (visibility === "hidden") return;
    api.listPairs().then(setPairs).catch(() => {});
    api.listTemplates().then(setTemplates).catch(() => {});
  }, [visibility]);

  async function rerun(id: number) {
    setMessage("");
    try {
      const job = await api.rerunGeneration(id);
      setRerunJob(job.id);
    } catch (e) {
      setMessage(String(e));
    }
  }

  return (
    <div className="history-view">
      <div className="history-filters">
        <label>
          Saved prompt
          <NativeSelect value={pairId ?? ""} onChange={(e) => setPairId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">All</option>
            {pairs.map((p) => (
              <option key={p.id} value={p.id}>
                #{p.id} {p.title}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label>
          Workflow
          <NativeSelect
            value={templateId ?? ""}
            onChange={(e) => setTemplateId(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">All</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                #{t.id} {t.name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label>
          Status
          <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </NativeSelect>
        </label>
        <Button onClick={load}>Refresh</Button>
        {message && <p className="err">{message}</p>}
      </div>

      {generations.length === 0 && <p className="muted">No generations match.</p>}
      {generations.length > 0 && <ul className="history-list">
        {generations.map(g => (
          <li key={g.id}>
            <Button variant="ghost" className="history-item" aria-label={`View generation ${g.id}`} aria-expanded={selected?.id === g.id} onClick={() => setSelected(selected?.id === g.id ? null : g)}>
              <span>#{g.id} · {g.template_name ?? "Deleted workflow"}</span>
              <span className="muted">{g.status}</span>
            </Button>
          </li>
        ))}
      </ul>}

      {selected && (
        <section className="history-detail" aria-label="Generation details">
          <h3>
            #{selected.id} — {selected.status}
          </h3>
          <p className="muted">
            {selected.created_at}
            {selected.finished_at ? ` → ${selected.finished_at}` : ""}{" "}
            {selected.template_name ? `· template #${selected.template_id} ${selected.template_name}` : "· template deleted"}
            {selected.pair_version_id ? ` · pair version #${selected.pair_version_id}` : " · ad-hoc prompt"}
          </p>
          <h4>Positive</h4>
          <p>{selected.positive}</p>
          <h4>Negative</h4>
          <p>{selected.negative}</p>
          <p className="muted">
            seed: {selected.seed ?? "—"} · params: {JSON.stringify(selected.params)}
          </p>
          {selected.error && <p className="err">{selected.error}</p>}
          <div className="gallery">
            {selected.images.map((img) => (
              <a key={img.id} href={img.url} target="_blank" rel="noreferrer"><img src={img.url} alt={`Generated image from job ${selected.id}`} /></a>
            ))}
          </div>
          <Button onClick={() => rerun(selected.id)}>Re-run this generation</Button>
        </section>
      )}

      {rerunJob != null && <JobCard generationId={rerunJob} />}
    </div>
  );
}
