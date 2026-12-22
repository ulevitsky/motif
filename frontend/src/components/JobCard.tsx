import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { api } from "../api";
import type { GenerationRecord } from "../types";

const TERMINAL = ["done", "error", "lost"];

export default function JobCard({ generationId }: { generationId: number }) {
  const [job, setJob] = useState<Pick<GenerationRecord, "id" | "status" | "error" | "images" | "template_name"> | null>(null);

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    async function tick() {
      try {
        const g = await api.getGeneration(generationId);
        if (!alive) return;
        setJob(g);
        if (!TERMINAL.includes(g.status)) timer = window.setTimeout(tick, 1000);
      } catch (e) {
        if (alive) setJob({ id: generationId, status: "error", error: String(e), images: [], template_name: null });
      }
    }
    tick();
    return () => { alive = false; if (timer) window.clearTimeout(timer); };
  }, [generationId]);

  const running = !job || !TERMINAL.includes(job.status);
  const failed = job?.status === "error" || job?.status === "lost";
  return <div className="job-result" aria-live="polite" aria-busy={running}>
    <p className="job-status">
      {running && <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />}
      <strong>Job #{generationId}</strong>
      <span className={failed ? "error-text" : "muted"}>{job?.status ?? "Loading"}</span>
    </p>
    {job?.error && <p className="err" role="alert">{job.error}</p>}
    <div className="gallery">{job?.images.map(img => <a key={img.id} href={img.url} target="_blank" rel="noreferrer"><img src={img.url} alt={`Generated image from job ${generationId}`} /></a>)}</div>
  </div>;
}
