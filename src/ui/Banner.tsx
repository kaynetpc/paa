import type { ReactNode } from "react";
import { IconAlert, IconCheck, IconInfo } from "../windows/icons";

type BannerProps = {
  tone?: "info" | "success" | "warning" | "danger";
  title?: string;
  children: ReactNode;
  actions?: ReactNode;
};

export function Banner({ tone = "info", title, children, actions }: BannerProps) {
  const Icon = tone === "success" ? IconCheck : tone === "info" ? IconInfo : IconAlert;
  return (
    <div className={`paa-banner paa-banner-${tone}`} role={tone === "danger" ? "alert" : "status"}>
      <Icon />
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        <div>{children}</div>
        {actions && <div className="mt-2 flex gap-2">{actions}</div>}
      </div>
    </div>
  );
}
