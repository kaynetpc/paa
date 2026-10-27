import { lazy, Suspense } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { BubbleWindow } from "../windows/bubble/BubbleWindow";
import { PanelWindow } from "../windows/panel/PanelWindow";

const DevGallery = import.meta.env.DEV
  ? lazy(() => import("../dev/Gallery").then((mod) => ({ default: mod.Gallery })))
  : null;

export function App() {
  if (DevGallery && window.location.hash === "#gallery") {
    return (
      <Suspense fallback={null}>
        <DevGallery />
      </Suspense>
    );
  }
  if (getCurrentWindow().label === "panel") {
    return <PanelWindow />;
  }
  return <BubbleWindow />;
}
