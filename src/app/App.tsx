import { getCurrentWindow } from "@tauri-apps/api/window";
import { BubbleWindow } from "../windows/bubble/BubbleWindow";
import { PanelWindow } from "../windows/panel/PanelWindow";

export function App() {
  if (getCurrentWindow().label === "panel") {
    return <PanelWindow />;
  }
  return <BubbleWindow />;
}
