export type ChatStreamEvent =
  | { kind: "delta"; text: string }
  | { kind: "error"; message: string }
  | { kind: "done" };

// Turns a stream of SSE bytes into chat events; comments are skipped,
// "data: [DONE]" comes last and an {"error": ...} event is terminal.
export async function* readSseEvents(body: AsyncIterable<Uint8Array> | Iterable<Uint8Array>): AsyncGenerator<ChatStreamEvent> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let end;
    while ((end = buffer.indexOf("\n\n")) !== -1) {
      const event = parseEvent(buffer.slice(0, end));
      buffer = buffer.slice(end + 2);
      if (event) yield event;
    }
  }
}

function parseEvent(block: string): ChatStreamEvent | null {
  const data = block.split("\n").filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
  if (!data) return null;
  if (data === "[DONE]") return { kind: "done" };
  try {
    const payload = JSON.parse(data);
    if (typeof payload.delta === "string") return { kind: "delta", text: payload.delta };
    if (typeof payload.error === "string") return { kind: "error", message: payload.error };
  } catch { /* not an event we understand */ }
  return null;
}
