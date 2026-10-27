import { getCurrentWindow } from "@tauri-apps/api/window";
import { useRef, type PointerEvent } from "react";
import { openPanel } from "../../lib/tauri/shell";
import { Mark } from "../icons";

const DRAG_THRESHOLD = 4;

export function BubbleWindow() {
  const drag = useRef({ x: 0, y: 0, moved: false });

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) {
      return;
    }
    drag.current = { x: event.screenX, y: event.screenY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    if (event.buttons !== 1 || drag.current.moved) {
      return;
    }
    const dx = Math.abs(event.screenX - drag.current.x);
    const dy = Math.abs(event.screenY - drag.current.y);
    if (dx < DRAG_THRESHOLD && dy < DRAG_THRESHOLD) {
      return;
    }
    drag.current.moved = true;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    void getCurrentWindow().startDragging();
  }

  function onPointerUp() {
    const moved = drag.current.moved;
    drag.current.moved = false;
    if (!moved) {
      void openPanel();
    }
  }

  return (
    <button
      type="button"
      aria-label="Open PAA. Click to open, drag to move."
      title="Click to open. Drag to move."
      className="paa-bubble h-full w-full cursor-grab active:cursor-grabbing"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      <Mark className="h-full w-full" />
    </button>
  );
}
