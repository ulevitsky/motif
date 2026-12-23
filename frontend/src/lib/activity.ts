import { toast } from "sonner";

let pending = 0;
const listeners = new Set<() => void>();
export const activity = {
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  getSnapshot: () => pending,
};

function update(delta: number) {
  pending += delta;
  listeners.forEach(listener => listener());
}

export function trackRequest(path: string, method: string) {
  if (method === "GET" && path === "/settings/llm-status") return () => {};
  // Job polling has its own persistent status card.
  const silent = method === "GET" && /^\/generations\/\d+$/.test(path);
  const mutation = method !== "GET";
  const label = path.includes("test-") ? "Testing connection" : path === "/uploads" ? "Uploading image" :
    path === "/enhancement/run" ? "Enhancing prompts" : path === "/enhancement/accept" ? "Validating changes" :
    path.includes("/generations") ? "Queuing generation" : method === "DELETE" ? "Deleting template" : "Saving changes";
  if (!silent) update(1);
  const id = mutation ? toast.loading(`${label}…`) : undefined;
  let finished = false;
  return (error?: string, result?: unknown) => {
    if (finished) return;
    finished = true;
    if (!silent) update(-1);
    const check = result as { ok?: boolean; detail?: string } | undefined;
    const failure = error || (check?.ok === false ? check.detail || "Connection test failed" : undefined);
    if (failure) toast.error(failure, { id: id ?? `request-error-${path}`, duration: 7000 });
    else if (mutation) toast.success(path.includes("test-") ? "Connection verified" : path === "/uploads" ? "Image uploaded" :
      path === "/enhancement/run" ? "Prompts ready to review" : path === "/enhancement/accept" ? "Changes validated" :
      path.includes("/generations") ? "Generation queued" : method === "DELETE" ? "Template deleted" : "Changes saved", { id });
  };
}
