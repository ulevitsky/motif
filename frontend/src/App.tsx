import { useSyncExternalStore } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Aperture, ArrowUpRight, Box, ChevronRight, History, LoaderCircle, MessageCircle, Settings2, SlidersHorizontal, Sparkles, Workflow } from "lucide-react";
import { Toaster } from "sonner";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { activity } from "./lib/activity";
import ChatView from "./views/ChatView";
import GenerateView from "./views/GenerateView";
import HistoryView from "./views/HistoryView";
import SettingsView from "./views/SettingsView";
import TemplatesView from "./views/TemplatesView";
import ModelsView from "./views/ModelsView";
import ProfilesView from "./views/ProfilesView";

const NAVIGATION = [
  {
    label: "Studio",
    tabs: [
      { to: "/generate", label: "Generate", icon: Sparkles, description: "Write a prompt, choose a workflow, and generate an image with ComfyUI." },
      { to: "/chat", label: "Chat", icon: MessageCircle, description: "Talk with the language model connected in Settings." },
      { to: "/history", label: "History", icon: History, description: "Browse past generations and revisit their prompts and settings." },
    ],
  },
  {
    label: "Configuration",
    tabs: [
      { to: "/templates", label: "Workflows", icon: Workflow, description: "Import ComfyUI workflows and choose which parameters to expose." },
      { to: "/models", label: "Image models", icon: Box, description: "Manage the prompt guidance Motif uses for each image model." },
      { to: "/profiles", label: "Enhancement profiles", icon: SlidersHorizontal, description: "Customize how your language model refines and expands prompts." },
      { to: "/settings", label: "Settings", icon: Settings2, description: "Connect ComfyUI and configure your language model providers." },
    ],
  },
];

const tabs = NAVIGATION.flatMap(group => group.tabs);

export default function App() {
  const { pathname } = useLocation();
  const current = tabs.find(tab => tab.to === pathname) ?? tabs[0];
  const isGenerate = current.to === "/generate";
  const pending = useSyncExternalStore(activity.subscribe, activity.getSnapshot);

  return (
    <div className="app">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <aside className="sidebar">
        <NavLink to="/generate" className="brand" aria-label="Motif home">
          <span className="brand-mark"><Aperture size={23} strokeWidth={1.5} aria-hidden="true" /></span>
          <span>motif<span className="brand-dot">.</span></span>
        </NavLink>
        <nav aria-label="Main navigation">
          {NAVIGATION.map(group => (
            <div className="nav-group" key={group.label}>
              <p className="nav-label">{group.label}</p>
              {group.tabs.map(({ to, label, icon: Icon }) => (
                <NavLink key={to} to={to}>
                  <Icon size={17} strokeWidth={1.7} aria-hidden="true" />
                  <span>{label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="brand-mark"><span className="local-dot" /></span>
          <div><strong>Local workspace</strong><small>Single user</small></div>
        </div>
      </aside>
      <div className="app-content">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><ChevronRight size={13} aria-hidden="true" /><strong>{current.label}</strong></div>
          <Badge className="request-status" role="status">
            {pending ? <><LoaderCircle size={13} className="animate-spin" aria-hidden="true" /> Working…</> : <><span className="local-dot" /> Idle</>}
          </Badge>
        </header>
        <main id="main-content" tabIndex={-1}>
          <div className={isGenerate ? "page-heading studio-hero" : "page-heading"}>
            <div>
              <h1>{isGenerate ? <>Image <em>studio</em></> : current.label}</h1>
              <p>{current.description}</p>
              {isGenerate && <Button asChild size="sm"><NavLink to="/history">View history <ArrowUpRight aria-hidden="true" /></NavLink></Button>}
            </div>
          </div>
          <Routes>
            <Route path="/" element={<Navigate to="/generate" replace />} />
            <Route path="/generate" element={<GenerateView />} />
            <Route path="/pairs" element={<Navigate to="/generate" replace />} />
            <Route path="/templates" element={<TemplatesView />} />
            <Route path="/profiles" element={<ProfilesView />} />
            <Route path="/models" element={<ModelsView />} />
            <Route path="/history" element={<HistoryView />} />
            <Route path="/chat" element={<ChatView />} />
            <Route path="/settings" element={<SettingsView />} />
            <Route path="*" element={<Navigate to="/generate" replace />} />
          </Routes>
        </main>
      </div>
      <Toaster theme="dark" richColors closeButton position="bottom-right" />
    </div>
  );
}
