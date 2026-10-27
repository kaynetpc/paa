import type { ReactNode } from "react";

type ListRowProps = {
  title: string;
  meta?: string;
  selected?: boolean;
  onOpen?: () => void;
  action?: ReactNode;
};

export function ListRow({ title, meta, selected = false, onOpen, action }: ListRowProps) {
  return (
    <div className="paa-row flex items-center gap-2 rounded-lg px-2 py-2" aria-current={selected || undefined}>
      <button type="button" className="min-w-0 flex-1 rounded-md text-left" onClick={onOpen}>
        <span className="block truncate text-sm font-medium">{title}</span>
        {meta && <span className="paa-meta block truncate">{meta}</span>}
      </button>
      {action}
    </div>
  );
}
