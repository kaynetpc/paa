import { useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  variant?: "quiet" | "danger";
  children: ReactNode;
};

export function IconButton({
  label,
  variant = "quiet",
  className = "",
  children,
  type = "button",
  ...props
}: IconButtonProps) {
  const tipId = useId();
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
    <span className="relative inline-flex">
      <button
        type={type}
        className={`paa-icon-btn ${variant === "danger" ? "paa-icon-btn-danger" : ""} ${className}`.trim()}
        aria-label={label}
        aria-describedby={open ? tipId : undefined}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        {...props}
      >
        {children}
      </button>
      {open && (
        <span id={tipId} role="tooltip" className="paa-tooltip top-full left-1/2 mt-1 -translate-x-1/2">
          {label}
        </span>
      )}
    </span>
  );
}
