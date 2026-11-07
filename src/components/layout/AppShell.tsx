import type { ReactNode } from "react";
import "./AppShell.css";

interface AppShellProps {
  sidebar: ReactNode;
  topbar: ReactNode;
  /** Faixa de resumo da máquina, abaixo da barra superior (visível em todas as abas). */
  summary?: ReactNode;
  console: ReactNode;
  consoleCollapsed: boolean;
  /** Elementos sobrepostos à área de conteúdo (ex.: avisos). */
  overlay?: ReactNode;
  children: ReactNode;
}

/** Estrutura geral: menu lateral à esquerda; topo, conteúdo e console à direita. */
export function AppShell({ sidebar, topbar, summary, console, consoleCollapsed, overlay, children }: AppShellProps) {
  return (
    <div className="app-shell">
      {sidebar}
      <div className={`app-shell__main${consoleCollapsed ? " is-console-collapsed" : ""}`}>
        {topbar}
        {summary}
        <div className="app-shell__stage">
          <main className="app-shell__content">{children}</main>
          {overlay}
        </div>
        {console}
      </div>
    </div>
  );
}
