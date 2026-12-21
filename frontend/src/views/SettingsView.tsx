import { Input } from "../components/ui/input";
import { Button } from "../components/ui/button";
import { useEffect, useState } from "react";
import { useBlocker, useBeforeUnload } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../api";
import type { APIResult, Settings } from "../types";

import ProviderSettings from "../components/ProviderSettings";

export default function SettingsView() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [comfyUrl, setComfyUrl] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [tests, setTests] = useState<{ comfy?: APIResult; llm?: APIResult }>({});

  useEffect(() => {
    api.getSettings().then((s) => {
      setSettings(s);
      setComfyUrl(s.comfyui_url);
      setBaseUrl(s.llm.base_url);
      setModel(s.llm.model);
    }).catch(e => setMessage(String(e)));
  }, []);

  const dirty =
    !!settings &&
    (comfyUrl !== settings.comfyui_url ||
      baseUrl !== settings.llm.base_url ||
      model !== settings.llm.model ||
      apiKey !== "");

  useBeforeUnload((e) => {
    if (dirty) { e.preventDefault(); e.returnValue = ""; }
  });

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    toast("Unsaved settings changes", {
      id: "settings-unsaved",
      description: "Leaving now discards your settings edits.",
      action: {
        label: "Leave anyway",
        onClick: () => {
          toast.dismiss("settings-unsaved");
          blocker.proceed?.();
        },
      },
      duration: 8000,
      onDismiss: () => blocker.reset?.(), // closing the toast = stay and keep edits
      onAutoClose: () => blocker.reset?.(),
    });
  }, [blocker.state, blocker.location?.pathname, dirty]);

  async function save() {
    setBusy(true);
    setMessage("");
    try {
      const patch: Parameters<typeof api.saveSettings>[0] = { comfyui_url: comfyUrl };
      patch.llm = { base_url: baseUrl, model };
      if (apiKey) patch.llm!.api_key = apiKey;
      const s = await api.saveSettings(patch);
      setSettings(s);
      setMessage("Saved");
      setApiKey("");
    } catch (e) {
      setMessage(`Save failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function runTest(which: "comfy" | "llm") {
    try {
      // test exactly what's on screen, not what's saved
      const result = which === "comfy"
        ? await api.testComfyUI(comfyUrl)
        : await api.testLLM({ base_url: baseUrl, model, ...(apiKey && { api_key: apiKey }) });
      setTests((t) => ({ ...t, [which]: result }));
    } catch (e) {
      setTests((t) => ({ ...t, [which]: { ok: false, detail: String(e) } }));
    }
  }

  return (
    <div className="settings-view">
      <h2>Settings</h2>
      <fieldset>
        <legend>ComfyUI</legend>
        <label>
          URL
          <Input value={comfyUrl} placeholder="http://127.0.0.1:8188" onChange={(e) => setComfyUrl(e.target.value)} />
        </label>
        <Button onClick={() => runTest("comfy")}>Test ComfyUI</Button>
        {tests.comfy && <p className={tests.comfy.ok ? "ok" : "err"}>{tests.comfy.detail}</p>}
      </fieldset>
      <fieldset>
        <legend>LLM (OpenAI-compatible)</legend>
        <label>
          Base URL (includes /v1)
          <Input value={baseUrl} placeholder="http://127.0.0.1:11434/v1" onChange={(e) => setBaseUrl(e.target.value)} />
        </label>
        <label>
          Model
          <Input value={model} onChange={(e) => setModel(e.target.value)} />
        </label>
        <label>
          API key {settings?.llm.api_key_set && <span className="muted">(one is saved — leave blank to keep it)</span>}
          <Input value={apiKey} type="password" placeholder={settings?.llm.api_key_set ? "********" : "optional"} onChange={(e) => setApiKey(e.target.value)} />
        </label>
        <Button onClick={() => runTest("llm")}>Test LLM</Button>
        {tests.llm && <p className={tests.llm.ok ? "ok" : "err"}>{tests.llm.detail}</p>}
      </fieldset>
      <ProviderSettings />
      <Button variant="default" onClick={save} disabled={busy}>
        {busy ? "Saving…" : "Save settings"}
      </Button>
      {message && <p className="muted">{message}</p>}
    </div>
  );
}
