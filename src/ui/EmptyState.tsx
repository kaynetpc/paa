import type { ReactNode } from "react";
import { Mark } from "../windows/icons";

export function EmptyState({ message, action }: { message: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
      <Mark className="h-10 w-10" />
      <p className="text-sm">{message}</p>
      {action}
    </div>
  );
}
