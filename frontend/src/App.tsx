import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import GenerateView from "./views/GenerateView";
import PairsView from "./views/PairsView";
import SettingsView from "./views/SettingsView";
import TemplatesView from "./views/TemplatesView";

const TABS: [string, string][] = [
  ["/generate", "Generate"],
  ["/pairs", "Pairs"],
  ["/templates", "Templates"],
  ["/history", "History"],
  ["/settings", "Settings"],
];

function ComingSoon({ name }: { name: string }) {
  return <p className="muted">{name} view is next in line.</p>;
}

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
          <Route path="/history" element={<ComingSoon name="History" />} />
          <Route path="/settings" element={<SettingsView />} />
        </Routes>
      </main>
    </div>
  );
}
