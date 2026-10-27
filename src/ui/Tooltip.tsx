import { useId, useRef, useState, type ReactNode } from "react";

type TooltipProps = {
  label: string;
  children: ReactNode;
};

export function Tooltip({ label, children }: TooltipProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const timer = useRef<number | null>(null);

  function show() {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
    }
    timer.current = window.setTimeout(() => setOpen(true), 400);
  }

  function hide() {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    setOpen(false);
  }

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocusCapture={show}
      onBlurCapture={hide}
    >
      <span className="inline-flex" aria-describedby={open ? id : undefined}>
        {children}
      </span>
      {open && (
        <span id={id} role="tooltip" className="paa-tooltip top-full left-1/2 mt-1 -translate-x-1/2">
          {label}
        </span>
      )}
    </span>
  );
}
