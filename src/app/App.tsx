import { HashRouter, NavLink, Navigate, Route, Routes } from "react-router";
import { BubbleWindow } from "../windows/bubble/BubbleWindow";
import { PanelWindow } from "../windows/panel/PanelWindow";

function navClass({ isActive }: { isActive: boolean }) {
  return isActive ? "text-neutral-900" : "text-neutral-400";
}

export function App() {
  return (
    <HashRouter>
      <div className="flex h-full flex-col bg-white text-neutral-900">
        <nav className="flex gap-4 border-b border-neutral-200 px-4 py-2 text-sm">
          <NavLink to="/bubble" className={navClass}>
            Bubble
          </NavLink>
          <NavLink to="/panel" className={navClass}>
            Panel
          </NavLink>
        </nav>
        <div className="min-h-0 flex-1">
          <Routes>
            <Route path="/" element={<Navigate to="/bubble" replace />} />
            <Route path="/bubble" element={<BubbleWindow />} />
            <Route path="/panel" element={<PanelWindow />} />
          </Routes>
        </div>
      </div>
    </HashRouter>
  );
}
