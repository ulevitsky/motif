import { Card } from "../components/ui/card";
import { Textarea } from "../components/ui/textarea";
import { Input } from "../components/ui/input";
import { Button } from "../components/ui/button";
import { useEffect, useState } from "react";
import { api } from "../api";
import type { TemplateDetail, TemplateParam, TemplateSummary } from "../types";

import ModelSelect from "../components/ModelSelect";

type DraftParams = Record<string, TemplateParam>;

function nodeClass(detail: TemplateDetail, nodeId: string): string {
  const api = detail.api_json as Record<string, { class_type?: string }> | undefined;
  return (api && typeof api === "object" && api[nodeId]?.class_type) || "";
}

/** ["COMBO", ["euler", ...]] → ["euler", ...]; other shapes → null */
function enumOptions(info: unknown, cls: string, input: string): string[] | null {
  const required = (info as Record<string, { input?: { required?: Record<string, unknown[]> } }>)?.[cls]?.input
    ?.required;
  const spec = required?.[input];
  if (Array.isArray(spec) && spec[0] === "COMBO" && Array.isArray(spec[1])) return spec[1] as string[];
  return null;
}

function inferredType(info: unknown, cls: string, input: string): string {
  const required = (info as Record<string, { input?: { required?: Record<string, unknown[]> } }>)?.[cls]?.input
    ?.required;
  const spec = required?.[input];
  if (Array.isArray(spec) && typeof spec[0] === "string") {
    if (spec[0] === "INT") return "int";
    if (spec[0] === "FLOAT") return "float";
    if (spec[0] === "STRING" || spec[0] === "COMBO") return "str";
  }
  return "str";
}

export default function TemplatesView() {
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [detail, setDetail] = useState<TemplateDetail | null>(null);
  const [importModelId, setImportModelId] = useState<number | null>(null);
  const [modelId, setModelId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [jsonText, setJsonText] = useState("");
  const [positive, setPositive] = useState<string[]>([]);
  const [negative, setNegative] = useState<string[]>([]);
  const [params, setParams] = useState<DraftParams>({});
  const [newNodeId, setNewNodeId] = useState("");
  const [newInput, setNewInput] = useState("");
  const [newValue, setNewValue] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    setTemplates(await api.listTemplates());
  }

  useEffect(() => {
    load().catch((e) => setMessage(String(e)));
  }, []);

  function open(id: number) {
    api
      .getTemplate(id)
      .then((d) => {
        setDetail(d);
        setModelId(d.model_id);
        setPositive(d.slot_map.positive);
        setNegative(d.slot_map.negative);
        setParams(d.slot_map.params);
        setMessage("");
      })
      .catch((e) => setMessage(String(e)));
  }

  function toggle(list: string[], id: string, set: (v: string[]) => void) {
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  }

  async function saveSlots() {
    if (!detail) return;
    try {
      const summary = await api.updateTemplate(detail.id, {
        positive,
        negative,
        image: detail.slot_map.image,
        params,
        model_id: modelId,
      });
      await load();
      setMessage(`Saved template "${summary.name}"`);
    } catch (e) {
      setMessage(String(e));
    }
  }

  async function remove(id: number) {
    if (!window.confirm(`Delete template #${id}? Generation history is unaffected.`)) return;
    try {
      await api.deleteTemplate(id);
      if (detail?.id === id) setDetail(null);
      await load();
    } catch (e) {
      setMessage(String(e));
    }
  }

  async function addParam() {
    if (!detail) return;
    const cls = nodeClass(detail, newNodeId);
    const info = await api.objectInfo(cls).catch(() => null);
    const options = info ? enumOptions(info, cls, newInput) : null;
    const key = newInput || cls || "param";
    setParams({
      ...params,
      [key]: {
        node: newNodeId,
        input: newInput,
        type: info ? inferredType(info, cls, newInput) : "str",
        default: options ? options[0] : newValue,
      },
    });
    if (options && options[0] !== undefined) setNewValue(options[0]);
  }

  return (
    <div className="workflows-view">
      <Card className="card">
        <h2 className="form-heading">Import workflow</h2>
        <label>
          Name
          <Input value={name} placeholder="SDXL txt2img" onChange={(e) => setName(e.target.value)} />
        </label>
        <ModelSelect value={importModelId} onChange={setImportModelId} />
        <label>
          Workflow JSON — paste ComfyUI's <strong>Save (API format)</strong> export
          <Textarea value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
        </label>
        <Button
          onClick={async () => {
            setMessage("");
            try {
              const t = await api.importTemplate(name || "Untitled", jsonText, importModelId);
              setName("");
              setJsonText("");
              await load();
              open(t.id);
            } catch (e) {
              setMessage(String(e));
            }
          }}
          disabled={!jsonText.trim()}
        >
          Import template
        </Button>
        {message && <p className="muted">{message}</p>}
      </Card>

      <Card className="card">
        <h2 className="form-heading">Imported workflows</h2>
        {templates.length === 0 && <p className="muted">Nothing imported yet.</p>}
        <ul>
          {templates.map((t) => (
            <li key={t.id}>
              <Button onClick={() => open(t.id)}>
                #{t.id} {t.name}
              </Button>{" "}
              <span className="muted">
                {t.inpaint_shaped ? "inpaint (v1: no)" : t.slot_map.image ? "img+text → img" : "text → img"}
              </span>
            </li>
          ))}
        </ul>
      </Card>

      {detail && (
        <Card className="card workflow-detail">
          <h3>
            #{detail.id} — {detail.name}{" "}
            {detail.validated ? <span className="ok">validated</span> : <span className="muted">not validated</span>}
          </h3>
          {detail.inpaint_shaped && (
            <p className="err">This workflow is inpaint-shaped (mask loader). Not supported in v1.</p>
          )}
          <ModelSelect value={modelId} onChange={setModelId} />
          <h4>Positive prompt nodes</h4>
          {detail.candidates.length === 0 && <p className="muted">No text-encode nodes found.</p>}
          {detail.candidates.map((id) => (
            <label key={id}>
              <Input type="checkbox" checked={positive.includes(id)} onChange={() => toggle(positive, id, setPositive)} />{" "}
              node {id} ({nodeClass(detail, id) || "?"})
            </label>
          ))}
          <h4>Negative prompt nodes</h4>
          {detail.candidates.map((id) => (
            <label key={id}>
              <Input type="checkbox" checked={negative.includes(id)} onChange={() => toggle(negative, id, setNegative)} />{" "}
              node {id} ({nodeClass(detail, id) || "?"})
            </label>
          ))}
          <h4>Exposed parameters</h4>
          <table>
            <thead>
              <tr>
                <th>name</th>
                <th>node</th>
                <th>input</th>
                <th>type</th>
                <th>default</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(params).map(([key, p]) => (
                <tr key={key}>
                  <td>{key}</td>
                  <td>{p.node}</td>
                  <td>{p.input}</td>
                  <td>{p.type}</td>
                  <td>
                    <Input
                      value={String(p.default ?? "")}
                      onChange={(e) => setParams({ ...params, [key]: { ...p, default: e.target.value } })}
                    />
                  </td>
                  <td>
                    <Button
                      onClick={() => {
                        const next = { ...params };
                        delete next[key];
                        setParams(next);
                      }}
                    >
                      ✕
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Add an input as a parameter — e.g. expose a checkpoint list. Node{" "}
            <Input value={newNodeId} placeholder="node id" onChange={(e) => setNewNodeId(e.target.value)} />
            input <Input value={newInput} placeholder="input name" onChange={(e) => setNewInput(e.target.value)} />
            value <Input value={newValue} placeholder="default (optional)" onChange={(e) => setNewValue(e.target.value)} />
            <Button onClick={addParam} disabled={!newNodeId || !newInput}>
              Add
            </Button>
          </p>
          <Button variant="default" onClick={saveSlots}>Save workflow settings</Button>
          <Button onClick={() => remove(detail.id)}>Delete template</Button>
        </Card>
      )}

    </div>
  );
}
