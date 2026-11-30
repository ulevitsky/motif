import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import GenerateView from "./views/GenerateView";
import HistoryView from "./views/HistoryView";
import PairsView from "./views/PairsView";
import SettingsView from "./views/SettingsView";
import TemplatesView from "./views/TemplatesView";

import ModelsView from "./views/ModelsView";

import ProfilesView from "./views/ProfilesView";

const TABS: [string, string][] = [
  ["/generate", "Generate"],
  ["/pairs", "Pairs"],
  ["/templates", "Templates"],
  ["/models", "Models"],
  ["/profiles", "Profiles"],
  ["/history", "History"],
  ["/settings", "Settings"],
];

export default function App() {
  return (
    <div className="app">
      <nav>
        {TABS.map(([to, label]) => (
          <NavLink key={to} to={to} className={({ isActive }) => (isActive ? "active" : "")}>
            {label}
          </NavLink>
        ))}
      </nav>
      <main>
        <Routes>
          <Route path="/" element={<Navigate to="/generate" replace />} />
          <Route path="/generate" element={<GenerateView />} />
          <Route path="/pairs" element={<PairsView />} />
          <Route path="/templates" element={<TemplatesView />} />
          <Route path="/profiles" element={<ProfilesView />} />
          <Route path="/models" element={<ModelsView />} />
          <Route path="/history" element={<HistoryView />} />
          <Route path="/settings" element={<SettingsView />} />
        </Routes>
      </main>
    </div>
  );
}
