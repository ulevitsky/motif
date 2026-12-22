import { Card } from "../components/ui/card";
import { NativeSelect } from "../components/ui/native-select";
import { Button } from "../components/ui/button";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { GenerationRecord, PairSummary, TemplateSummary } from "../types";
import JobCard from "../components/JobCard";

const STATUSES = ["queued", "running", "done", "error", "lost"];

export default function HistoryView() {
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
    load();
  }, [load]);

  useEffect(() => {
    api.listPairs().then(setPairs).catch(() => {});
    api.listTemplates().then(setTemplates).catch(() => {});
  }, []);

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
      <Card className="card history-filters">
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
      </Card>

      {generations.length === 0 && <p className="muted">No generations match.</p>}
      <div className="gallery">
        {generations.map((g) => (
          <Card className="card history-item" key={g.id} role="button" tabIndex={0} aria-label={`View generation ${g.id}`} onClick={() => setSelected(g)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(g); } }}>
            <p>
              <strong>#{g.id}</strong> {g.template_name ?? "(template deleted)"} —{" "}
              <span className={g.status === "done" ? "ok" : g.status === "error" || g.status === "lost" ? "err" : "muted"}>
                {g.status}
              </span>
            </p>
            {g.images.slice(0, 1).map((img) => (
              <img key={img.id} src={img.url} alt={`generation ${g.id}`} />
            ))}
            {!g.images.length && <p className="muted">no images</p>}
          </Card>
        ))}
      </div>

      {selected && (
        <Card className="card history-detail">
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
              <img key={img.id} src={img.url} alt="generated" />
            ))}
          </div>
          <Button onClick={() => rerun(selected.id)}>Re-run this generation</Button>
        </Card>
      )}

      {rerunJob != null && <JobCard generationId={rerunJob} />}
    </div>
  );
}
