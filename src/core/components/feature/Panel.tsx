import { useState, type ReactNode } from "react";
import { Icon, type IconName } from "../common/Icon";

interface PanelProps {
  title: string;
  icon?: IconName;
  /** Elemento à direita do título (ex.: <Badge>). */
  badge?: ReactNode;
  actions?: ReactNode;
  className?: string;
  /** Permite expandir/recolher o conteúdo clicando no título. Começa sempre recolhido. */
  collapsible?: boolean;
  children: ReactNode;
}

export function Panel({ title, icon, badge, actions, className, collapsible, children }: PanelProps) {
  const [open, setOpen] = useState(false);
  const expanded = !collapsible || open;

  const titleContent = (
    <>
      {icon && <Icon name={icon} size={15} />}
      {title}
    </>
  );

  return (
    <section className={`panel${collapsible ? " panel--collapsible" : ""}${className ? ` ${className}` : ""}`}>
      <header className={`panel__head${collapsible && !expanded ? " is-collapsed" : ""}`}>
        <h2 className="panel__title">
          {collapsible ? (
            <button type="button" className="panel__toggle" aria-expanded={expanded} onClick={() => setOpen((v) => !v)}>
              {titleContent}
              <Icon name={expanded ? "chevronUp" : "chevronDown"} size={14} className="panel__chevron" />
            </button>
          ) : (
            titleContent
          )}
        </h2>
        {badge}
        {actions && <div className="panel__actions">{actions}</div>}
      </header>
      {expanded && <div className="panel__body">{children}</div>}
    </section>
  );
}
