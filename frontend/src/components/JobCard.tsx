import { useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, LoaderCircle } from "lucide-react";
import { api } from "../api";
import type { GenerationRecord } from "../types";
import { Badge } from "./ui/badge";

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
  return <div className="card job-card" aria-live="polite" aria-busy={running}>
    <div className="job-status">
      {running ? <LoaderCircle size={17} className="animate-spin text-primary" /> : failed ? <CircleAlert size={17} className="text-destructive" /> : <CheckCircle2 size={17} className="ok" />}
      <strong>{!job ? "Loading generation" : job.status === "queued" ? "Your image is in the queue" : job.status === "running" ? "Bringing your idea to life" : failed ? "Generation needs attention" : "Your creation is ready"}</strong>
      <Badge className={failed ? "text-destructive" : job?.status === "done" ? "ok" : ""}>{job?.status ?? "loading"}</Badge>
    </div>
    <p className="muted">Job #{generationId}{job?.template_name ? ` · ${job.template_name}` : ""}</p>
    {running && <><div className="job-progress" /><p className="muted">You can keep creating while your workflow runs.</p></>}
    {job?.error && <p className="err" role="alert">{job.error}</p>}
    <div className="gallery">{job?.images.map(img => <a key={img.id} href={img.url} target="_blank" rel="noreferrer"><img src={img.url} alt={`Generated image from job ${generationId}`} /></a>)}</div>
  </div>;
}
