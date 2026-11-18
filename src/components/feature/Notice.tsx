import type { ReactNode } from "react";
import { Icon, type IconName } from "../common/Icon";

export type NoticeVariant = "safe" | "info" | "warn" | "danger";

const ICONS: Record<NoticeVariant, IconName> = {
  safe: "shield",
  info: "info",
  warn: "alert",
  danger: "alertCircle",
};

interface NoticeProps {
  variant: NoticeVariant;
  title: string;
  children?: ReactNode;
}

export function Notice({ variant, title, children }: NoticeProps) {
  return (
    <div className={`notice notice-${variant}`} role={variant === "warn" || variant === "danger" ? "alert" : "note"}>
      <Icon name={ICONS[variant]} size={18} className="notice__icon" />
      <div>
        <div className="notice__title">{title}</div>
        {children && <div className="notice__body">{children}</div>}
      </div>
    </div>
  );
}
