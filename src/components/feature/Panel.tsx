import type { ReactNode } from "react";
import { Icon, type IconName } from "../common/Icon";

interface PanelProps {
  title: string;
  icon?: IconName;
  /** Elemento à direita do título (ex.: <Badge>). */
  badge?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function Panel({ title, icon, badge, actions, className, children }: PanelProps) {
  return (
    <section className={`panel${className ? ` ${className}` : ""}`}>
      <header className="panel__head">
        <h2 className="panel__title">
          {icon && <Icon name={icon} size={15} />}
          {title}
        </h2>
        {badge}
        {actions && <div className="panel__actions">{actions}</div>}
      </header>
      <div className="panel__body">{children}</div>
    </section>
  );
}
