import { useSyncExternalStore } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Aperture, ArrowUpRight, BookOpen, Box, ChevronRight, History, Layers3, LoaderCircle, MessageCircle, Settings2, SlidersHorizontal, Sparkles, Workflow } from "lucide-react";
import { Toaster } from "sonner";
import { activity } from "./lib/activity";
import ChatView from "./views/ChatView";
import GenerateView from "./views/GenerateView";
import HistoryView from "./views/HistoryView";
import PairsView from "./views/PairsView";
import SettingsView from "./views/SettingsView";
import TemplatesView from "./views/TemplatesView";
import ModelsView from "./views/ModelsView";
import ProfilesView from "./views/ProfilesView";

const TABS = [
  { to: "/generate", label: "Generate", icon: Sparkles, description: "Turn your imagination into something visual." },
  { to: "/chat", label: "Chat", icon: MessageCircle, description: "A plain conversation with the model you connected in Settings." },
  { to: "/pairs", label: "Prompt library", icon: BookOpen, description: "Good ideas deserve a place to grow. Save, refine, and reuse your prompts." },
  { to: "/templates", label: "Workflows", icon: Workflow, description: "Connect your ComfyUI workflows and make them your own." },
  { to: "/models", label: "Image models", icon: Box, description: "Give every model the guidance it needs to create its best work." },
  { to: "/profiles", label: "Enhancement profiles", icon: SlidersHorizontal, description: "Shape how AI transforms your ideas into detailed prompts." },
  { to: "/history", label: "History", icon: History, description: "Every experiment, all in one place. Revisit and create again." },
  { to: "/settings", label: "Settings", icon: Settings2, description: "Your local studio, connected the way you like it." },
];

export default function App() {
  const { pathname } = useLocation();
  const current = TABS.find(tab => tab.to === pathname) ?? TABS[0];
  const pending = useSyncExternalStore(activity.subscribe, activity.getSnapshot);
  return (
    <div className="app">
      <aside className="sidebar">
        <NavLink to="/generate" className="brand"><span className="brand-mark"><Aperture size={26} /></span><span>motif<span className="brand-dot">.</span></span></NavLink>
        <div className="workspace-label">PERSONAL WORKSPACE</div>
        <nav aria-label="Main navigation">
          {TABS.map(({ to, label, icon: Icon }, index) => <NavLink key={to} to={to} className={({ isActive }) => `${isActive ? "active" : ""} ${index === 6 ? "settings-link" : ""}`}>
            <Icon size={18} /><span>{label}</span>{to === pathname && <span className="nav-dot" />}
          </NavLink>)}
        </nav>
        <div className="sidebar-note"><Layers3 size={19} /><strong>A little idea. Endless possibilities.</strong><p>Your creative space for prompt-driven image generation.</p><NavLink to="/templates">Manage workflows <ArrowUpRight size={14} /></NavLink></div>
        <div className="local-workspace"><span className="avatar">M</span><div><strong>My workspace</strong><small>Local · Single user</small></div><span className="local-dot" /></div>
      </aside>
      <div className="app-content">
        <header className="topbar"><div><span>Workspace</span><ChevronRight size={14} /><strong>{current.label}</strong></div><span className="request-status" role="status">{pending ? <><LoaderCircle size={14} className="animate-spin" /> Working…</> : <><span className="local-dot" /> Local workspace</>}</span></header>
        <main>
          <div className="page-heading"><div><div className="eyebrow">YOUR CREATIVE STUDIO</div><h1>{current.label === "Generate" ? "Let’s create something." : current.label}</h1><p>{current.description}</p></div><span className="studio-badge"><Aperture size={15} /> Motif studio</span></div>
          <Routes>
            <Route path="/" element={<Navigate to="/generate" replace />} />
            <Route path="/generate" element={<GenerateView />} />
            <Route path="/pairs" element={<PairsView />} />
            <Route path="/templates" element={<TemplatesView />} />
            <Route path="/profiles" element={<ProfilesView />} />
            <Route path="/models" element={<ModelsView />} />
            <Route path="/history" element={<HistoryView />} />
            <Route path="/chat" element={<ChatView />} />
            <Route path="/settings" element={<SettingsView />} />
            <Route path="*" element={<Navigate to="/generate" replace />} />
          </Routes>
          <footer>Made for the ideas you haven’t had yet.<span>Motif · Your local image studio</span></footer>
        </main>
      </div>
      <Toaster richColors closeButton position="bottom-right" />
    </div>
  );
}
