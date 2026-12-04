import type { ReactNode } from "react";
import "./AppShell.css";

interface AppShellProps {
  sidebar: ReactNode;
  topbar: ReactNode;
  /** Faixa de resumo da máquina, abaixo da barra superior (o App só a envia na aba Sistema). */
  summary?: ReactNode;
  /** Elementos sobrepostos à área de conteúdo (ex.: avisos). */
  overlay?: ReactNode;
  children: ReactNode;
}

/** Estrutura geral: menu lateral à esquerda; topo, resumo e conteúdo à direita. */
export function AppShell({ sidebar, topbar, summary, overlay, children }: AppShellProps) {
  return (
    <div className="app-shell">
      {sidebar}
      <div className="app-shell__main">
        {topbar}
        {summary}
        <div className="app-shell__stage">
          <main className="app-shell__content">{children}</main>
          {overlay}
        </div>
      </div>
    </div>
  );
}
