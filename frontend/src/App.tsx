import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import {
  DockviewDefaultTab,
  DockviewReact,
  themeAbyss,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from "dockview-react";
import { LoaderCircle } from "lucide-react";
import { Toaster } from "sonner";
import { activity } from "./lib/activity";
import ChatView from "./views/ChatView";
import GenerateView from "./views/GenerateView";
import HistoryView from "./views/HistoryView";
import SettingsView from "./views/SettingsView";
import TemplatesView from "./views/TemplatesView";
import ModelsView from "./views/ModelsView";
import ProfilesView from "./views/ProfilesView";

const tabs = [
  { path: "/generate", title: "Generate", View: GenerateView },
  { path: "/history", title: "History", View: HistoryView },
  { path: "/chat", title: "Chat", View: ChatView },
  { path: "/templates", title: "Workflows", View: TemplatesView },
  { path: "/models", title: "Image models", View: ModelsView },
  { path: "/profiles", title: "Enhancement profiles", View: ProfilesView },
  { path: "/settings", title: "Settings", View: SettingsView },
];

const generatePath = tabs[0].path;

function WorkspacePanel({ api }: IDockviewPanelProps) {
  const { pathname } = useLocation();
  const tab = tabs.find(tab => tab.path === api.id);
  if (!tab) return null;

  const active = pathname === tab.path;
  // Keep the composer and its running generation alive while other tabs are open.
  if (!active && tab.path !== generatePath) return null;

  return (
    <div className="workspace-scroll">
      <div className="workspace-page">
        <h1>{tab.title}</h1>
        <tab.View />
      </div>
    </div>
  );
}

function WorkspaceTab(props: IDockviewPanelHeaderProps) {
  return <DockviewDefaultTab {...props} hideClose />;
}

function WorkspaceBrand() {
  return <Link to={generatePath} className="brand">Motif</Link>;
}

function WorkspaceActivity() {
  const pending = useSyncExternalStore(activity.subscribe, activity.getSnapshot);
  return (
    <span className="request-status" role="status">
      {pending > 0 && <><LoaderCircle size={14} className="animate-spin" aria-hidden="true" /><span className="sr-only">Working…</span></>}
    </span>
  );
}

const components = { workspace: WorkspacePanel };

function Workspace() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [dock, setDock] = useState<DockviewApi>();

  function initialize({ api }: DockviewReadyEvent) {
    for (const { path, title } of tabs) {
      api.addPanel({
        id: path,
        component: "workspace",
        title,
        inactive: path !== pathname,
        position: path === generatePath ? undefined : { referencePanel: generatePath, direction: "within" },
      });
    }
    api.getPanel(pathname)?.api.setActive();
    setDock(api);
  }

  useLayoutEffect(() => {
    if (!dock) return;
    const current = dock.getPanel(pathname);
    current?.api.setActive();
    const subscription = dock.onDidActivePanelChange(({ panel }) => {
      if (!panel || panel.id === pathname) return;
      // The Settings view can block navigation until its edits are resolved.
      if (pathname === "/settings") current?.api.setActive();
      void navigate(panel.id);
    });
    return () => subscription.dispose();
  }, [dock, navigate, pathname]);

  return (
    <div className="app">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <main id="main-content" tabIndex={-1} onKeyDownCapture={event => {
        // These tabs are the workspace's permanent destinations.
        if (event.target instanceof HTMLElement && event.target.getAttribute("role") === "tab"
          && (event.key === "Delete" || event.key === "Backspace")) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}>
        <DockviewReact
          className="workspace-dock"
          theme={themeAbyss}
          components={components}
          defaultTabComponent={WorkspaceTab}
          prefixHeaderActionsComponent={WorkspaceBrand}
          rightHeaderActionsComponent={WorkspaceActivity}
          onReady={initialize}
          hideBorders
          disableFloatingGroups
          dndEdges={false}
          onWillDrop={event => {
            if (event.kind !== "tab" && event.kind !== "header_space") event.preventDefault();
          }}
        />
      </main>
      <Toaster className="motif-toaster" theme="dark" closeButton position="bottom-right" />
    </div>
  );
}

export default function App() {
  const { pathname } = useLocation();
  return tabs.some(tab => tab.path === pathname) ? <Workspace /> : <Navigate to={generatePath} replace />;
}
