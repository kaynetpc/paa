import type { ReactNode } from "react";

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="paa-card flex flex-col gap-2">
      {title && <h3>{title}</h3>}
      {children}
    </section>
  );
}
