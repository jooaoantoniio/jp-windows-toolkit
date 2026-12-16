import type { ReactNode } from "react";
import "./AppShell.css";

interface AppShellProps {
  sidebar: ReactNode;
  topbar: ReactNode;
  /** Elementos sobrepostos à área de conteúdo (ex.: avisos). */
  overlay?: ReactNode;
  children: ReactNode;
}

/** Estrutura geral: barra superior em toda a largura; menu lateral à esquerda e conteúdo à direita. */
export function AppShell({ sidebar, topbar, overlay, children }: AppShellProps) {
  return (
    <div className="app-shell">
      {topbar}
      <div className="app-shell__body">
        {sidebar}
        <div className="app-shell__stage">
          <main className="app-shell__content">{children}</main>
          {overlay}
        </div>
      </div>
    </div>
  );
}
