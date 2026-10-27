import type { ButtonHTMLAttributes, ReactNode } from "react";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "quiet" | "danger";
  busy?: boolean;
  children: ReactNode;
};

const VARIANT = {
  primary: "paa-btn paa-btn-primary",
  secondary: "paa-btn paa-btn-secondary",
  quiet: "paa-btn paa-btn-quiet",
  danger: "paa-btn paa-btn-danger",
} as const;

export function Button({
  variant = "primary",
  busy = false,
  className = "",
  children,
  disabled,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`${VARIANT[variant]} ${className}`.trim()}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...props}
    >
      {busy && <span className="paa-spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}
