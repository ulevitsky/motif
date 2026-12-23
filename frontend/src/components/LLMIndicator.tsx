import { useEffect, useState } from "react";
import { api } from "../api";
import type { LLMStatus } from "../types";

const labels = { gpu: "GPU", cpu: "CPU", offline: "offline", unknown: "unknown", checking: "checking…" };

export function LLMIndicator() {
  const [status, setStatus] = useState<LLMStatus | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number;

    async function refresh() {
      try {
        const result = await api.getLLMStatus(controller.signal);
        if (!controller.signal.aborted) setStatus(result);
      } catch {
        if (!controller.signal.aborted) {
          setStatus({ state: "offline", detail: "Motif’s LLM status check is unavailable." });
        }
      }
      if (!controller.signal.aborted) timer = window.setTimeout(refresh, 15_000);
    }

    void refresh();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, []);

  const state = status?.state ?? "checking";
  return (
    <span className="llm-indicator" data-state={state} role="status" title={status?.detail}>
      <span className="llm-led" aria-hidden="true" />
      <span><span className="llm-indicator-name">LLM </span>{labels[state]}</span>
    </span>
  );
}
