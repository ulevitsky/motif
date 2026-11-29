import { useEffect, useState } from "react";
import { api } from "../api";
import type { GenerationRecord } from "../types";

const TERMINAL = ["done", "error", "lost"];

export default function JobCard({ generationId }: { generationId: number }) {
  const [job, setJob] = useState<GenerationRecord | null>(null);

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
        if (alive) {
          setJob({
            id: generationId,
            status: "error",
            error: String(e),
          } as GenerationRecord);
        }
      }
    }
    tick();
    return () => {
      alive = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [generationId]);

  if (!job) return <div className="card muted">Loading job #{generationId}…</div>;
  return (
    <div className="card">
      <h3>
        Job #{job.id}{" "}
        <span className={job.status === "done" ? "ok" : job.status === "error" || job.status === "lost" ? "err" : "muted"}>
          {job.status}
        </span>{" "}
        <span className="muted">{job.template_name ?? ""}</span>
      </h3>
      {job.error && <p className="err">{job.error}</p>}
      <div className="gallery">
        {job.images.map((img) => (
          <img key={img.id} src={img.url} alt="generated" />
        ))}
      </div>
    </div>
  );
}
