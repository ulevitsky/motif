import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { RefObject } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  DockviewDefaultTab,
  DockviewReact,
  themeAbyss,
  type DockviewApi,
  type DockviewPanelApi,
  type DockviewReadyEvent,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
  type SerializedDockview,
} from "dockview-react";
import { Aperture, LoaderCircle, Plus } from "lucide-react";
import { toast, Toaster } from "sonner";
import { Button } from "./components/ui/button";
import { LLMIndicator } from "./components/LLMIndicator";
import { activity } from "./lib/activity";
import ChatView from "./views/ChatView";
import GenerateView from "./views/GenerateView";
import HistoryView from "./views/HistoryView";
import SettingsView from "./views/SettingsView";
import TemplatesView from "./views/TemplatesView";
import ModelsView from "./views/ModelsView";
import ProfilesView from "./views/ProfilesView";

const layoutKey = "motif.workspace.v1";
const settingsPath = "/settings";
const settingsToastId = "settings-unsaved";
const settingsDirtyContext = createContext<RefObject<boolean> | null>(null);

function usePanelVisibility(api: DockviewPanelApi) {
  const subscribe = useCallback((notify: () => void) => {
    const active = api.onDidActiveChange(notify);
    const visible = api.onDidVisibilityChange(notify);
    return () => {
      active.dispose();
      visible.dispose();
    };
  }, [api]);
  return useSyncExternalStore(subscribe, () => api.isActive ? "active" : api.isVisible ? "visible" : "hidden");
}

function GeneratePanel({ api, containerApi }: IDockviewPanelProps) {
  const visibility = usePanelVisibility(api);
  return <GenerateView visibility={visibility} onOpenWorkflows={() => openPanel(containerApi, "/templates", api.group)} />;
}

function ChatPanel({ api, containerApi }: IDockviewPanelProps) {
  const visibility = usePanelVisibility(api);
  return <ChatView visibility={visibility} onOpenSettings={() => openPanel(containerApi, settingsPath, api.group)} />;
}

function HistoryPanel({ api }: IDockviewPanelProps) {
  const visibility = usePanelVisibility(api);
  return <HistoryView visibility={visibility} />;
}

function SettingsPanel() {
  const dirtyRef = useContext(settingsDirtyContext);
  const reportDirty = useCallback((value: boolean) => {
    if (dirtyRef) dirtyRef.current = value;
    if (!value) toast.dismiss(settingsToastId);
  }, [dirtyRef]);
  return <SettingsView reportDirty={reportDirty} />;
}

const panels = {
  "/generate": { title: "Generate", View: GeneratePanel },
  "/history": { title: "History", View: HistoryPanel },
  "/chat": { title: "Chat", View: ChatPanel },
  "/templates": { title: "Workflows", View: TemplatesView },
  "/models": { title: "Image models", View: ModelsView },
  "/profiles": { title: "Enhancement profiles", View: ProfilesView },
  [settingsPath]: { title: "Settings", View: SettingsPanel },
};

type PanelId = keyof typeof panels;
const panelIds = Object.keys(panels) as PanelId[];

function isPanelId(id: string): id is PanelId {
  return Object.hasOwn(panels, id);
}

function openPanel(dock: DockviewApi, id: PanelId, group = dock.activeGroup) {
  const panel = dock.getPanel(id) ?? dock.addPanel({
    id,
    title: panels[id].title,
    component: "workspace",
    position: group ? { referenceGroup: group, direction: "within" } : undefined,
  });
  panel.api.setActive();
}

function WorkspacePanel(props: IDockviewPanelProps) {
  if (!isPanelId(props.api.id)) return null;
  const { title, View } = panels[props.api.id];
  return (
    <div className="workspace-panel">
      <h1 className="sr-only">{title}</h1>
      <View {...props} />
    </div>
  );
}

function closePanel(api: DockviewPanelApi, dirty: boolean) {
  if (api.id !== settingsPath || !dirty) {
    api.close();
    return;
  }
  toast("Unsaved settings changes", {
    id: settingsToastId,
    description: "Closing Settings discards your edits.",
    action: { label: "Discard changes", onClick: () => api.close() },
    duration: 8000,
  });
}

function WorkspaceTab(props: IDockviewPanelHeaderProps) {
  const dirty = useContext(settingsDirtyContext);
  return <DockviewDefaultTab {...props} closeActionOverride={() => closePanel(props.api, dirty?.current ?? false)} />;
}

function AppHeader({ dock }: { dock?: DockviewApi }) {
  const pending = useSyncExternalStore(activity.subscribe, activity.getSnapshot);
  const selected = useRef(false);

  return (
    <header className="app-header">
      <div className="app-brand">
        <span className="app-brand-mark"><Aperture size={19} strokeWidth={1.5} aria-hidden="true" /></span>
        <span>motif<span className="app-brand-dot">.</span></span>
      </div>
      <div className="app-header-actions">
        <LLMIndicator />
        {pending > 0 && <span className="request-status" role="status">
          <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
          <span className="sr-only">Working…</span>
        </span>}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button size="sm" className="add-panel" disabled={!dock}><Plus aria-hidden="true" /> Add Panel</Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              className="panel-menu"
              align="end"
              sideOffset={4}
              collisionPadding={8}
              onCloseAutoFocus={event => {
                if (!selected.current || !dock) return;
                event.preventDefault();
                dock.focus();
                selected.current = false;
              }}
            >
              {panelIds.map(id => (
                <DropdownMenu.Item key={id} className="panel-menu-item" onSelect={() => {
                  if (!dock) return;
                  selected.current = true;
                  openPanel(dock, id);
                }}>
                  {panels[id].title}
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </header>
  );
}

const components = { workspace: WorkspacePanel };

function BlankWorkspace() {
  return null;
}

function restoreLayout(dock: DockviewApi) {
  try {
    const saved = localStorage.getItem(layoutKey);
    if (saved) {
      const layout = JSON.parse(saved) as SerializedDockview;
      if (Object.values(layout.panels).every(panel => isPanelId(panel.id) && panel.contentComponent === "workspace")) {
        dock.fromJSON(layout);
      }
    }
  } catch {
    dock.clear();
  }
  if (!dock.groups.length) dock.addGroup();
}

export default function App() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [dock, setDock] = useState<DockviewApi>();
  const settingsDirty = useRef(false);

  function initialize({ api }: DockviewReadyEvent) {
    restoreLayout(api);
    setDock(api);
  }

  useEffect(() => {
    if (!dock) return;
    let saved = JSON.stringify(dock.toJSON());
    const saveLayout = () => {
      try {
        const next = JSON.stringify(dock.toJSON());
        if (next === saved) return;
        localStorage.setItem(layoutKey, next);
        saved = next;
      } catch {
        // Docking still works when browser storage is unavailable.
      }
    };
    const subscription = dock.onDidLayoutChange(saveLayout);
    window.addEventListener("pagehide", saveLayout);
    return () => {
      subscription.dispose();
      window.removeEventListener("pagehide", saveLayout);
    };
  }, [dock]);

  useEffect(() => {
    if (!dock || pathname === "/") return;
    // Old panel URLs still work as shortcuts into the workspace.
    const id = pathname === "/pairs" ? "/generate" : pathname;
    if (isPanelId(id)) openPanel(dock, id);
    void navigate("/", { replace: true });
  }, [dock, navigate, pathname]);

  return (
    <settingsDirtyContext.Provider value={settingsDirty}>
      <div className="app">
        <a className="skip-link" href="#main-content">Skip to content</a>
        <AppHeader dock={dock} />
        <main id="main-content" aria-label="Motif workspace" tabIndex={-1} onKeyDownCapture={event => {
          if (!settingsDirty.current || (event.key !== "Delete" && event.key !== "Backspace")) return;
          if (!(event.target instanceof HTMLElement) || event.target.dataset.tabPanelId !== settingsPath) return;
          const settings = dock?.getPanel(settingsPath);
          if (!settings) return;
          event.preventDefault();
          event.stopPropagation();
          closePanel(settings.api, true);
        }}>
          <DockviewReact
            className="workspace-dock"
            theme={themeAbyss}
            components={components}
            defaultTabComponent={WorkspaceTab}
            watermarkComponent={BlankWorkspace}
            noPanelsOverlay="emptyGroup"
            onReady={initialize}
            disableFloatingGroups
          />
        </main>
      </div>
      <Toaster className="motif-toaster" theme="dark" closeButton position="bottom-right" />
    </settingsDirtyContext.Provider>
  );
}
