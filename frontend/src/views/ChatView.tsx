import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, LoaderCircle, MessageCircle, Settings2 } from "lucide-react";
import { Card } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Textarea } from "../components/ui/textarea";
import { api, chat } from "../api";
import type { ChatMessage } from "../types";

const STORAGE_KEY = "motif.chat";

function isChatMessage(value: unknown): value is ChatMessage {
  const m = value as { role?: unknown; content?: unknown };
  return typeof m === "object" && m !== null
    && (m.role === "user" || m.role === "assistant")
    && typeof m.content === "string";
}

function loadChat(): ChatMessage[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter(isChatMessage) : [];
  } catch { return []; }
}

export default function ChatView() {
  const [messages, setMessages] = useState<ChatMessage[]>(loadChat);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const [llmReady, setLlmReady] = useState<boolean | null>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let on = true;
    api.getSettings().then((s) => { if (on) setLlmReady(Boolean(s.llm.base_url && s.llm.model)); }).catch(() => { if (on) setLlmReady(false); });
    return () => { on = false; };
  }, []);

  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.map(({ role, content }) => ({ role, content })))); }, [messages]);

  const last = messages[messages.length - 1];
  const thinking = streaming && !(last?.role === "assistant" && last.content !== "");

  async function send() {
    const text = draft.trim();
    if (!text || streaming) return;
    setError("");
    setMessages(messages.slice(-199).concat({ role: "user", content: text }));
    setDraft("");
    setStreaming(true);
    try {
      await chat(messages.slice(-199).concat({ role: "user", content: text }), (piece) => {
        setMessages(current => {
          const thread = current.slice();
          if (thread[thread.length - 1]?.role !== "assistant") thread.push({ role: "assistant", content: "" });
          thread[thread.length - 1] = { role: "assistant", content: thread[thread.length - 1].content + piece };
          return thread;
        });
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      // keep partial replies, drop a reply that never produced any text
      setMessages(current => current[current.length - 1]?.role === "assistant" && current[current.length - 1].content === "" ? current.slice(0, -1) : current);
    } finally {
      setStreaming(false);
      boxRef.current?.focus();
    }
  }

  return (
    <Card className="chat-card">
      <div className="panel-heading">
        <div><span className="section-icon"><MessageCircle size={17} /></span><h2>Conversation</h2></div>
        <Button variant="outline" size="sm" onClick={() => { setMessages([]); setError(""); }} disabled={streaming} aria-label="Clear the conversation and start a new chat">New chat</Button>
      </div>
      <div className="chat-thread" role="log" aria-live="polite" aria-label="Chat conversation">
        {messages.length === 0 && <p className="muted">Start a conversation — the model answers as it writes.</p>}
        {messages.map((m, index) => <div key={index} className={`chat-message ${m.role}`}><span className="chat-who">{m.role === "user" ? "You" : "Model"}</span>{m.content}</div>)}
        {thinking && <p className="muted chat-thinking"><LoaderCircle size={13} className="animate-spin" />Thinking…</p>}
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {llmReady === false
        ? <div className="panel-body"><div className="setup-note"><Settings2 size={20} /><strong>No model selected yet</strong><p>Connect an OpenAI-compatible model in Settings and come back to chat with it.</p><Link to="/settings">Open Settings <ArrowUpRight size={14} /></Link></div></div>
        : <div className="chat-composer">
          <Textarea ref={boxRef} value={draft} onChange={e => setDraft(e.target.value)} placeholder="Write a message…" aria-label="Message for the model"
            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
          <Button variant="default" onClick={send} disabled={streaming || draft.trim() === ""} aria-label="Send the message">Send</Button>
        </div>}
    </Card>
  );
}
