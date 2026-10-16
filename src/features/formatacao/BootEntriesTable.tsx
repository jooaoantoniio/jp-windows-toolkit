/** A3 — tabela das entradas BCD lidas (apresentação; sem ações de remoção). */
import { Badge } from "../../components/feature/Badge";
import { EmptyState } from "../../components/feature/EmptyState";
import type { BcdReport, BootEntry } from "../../boot/types";

function Situation({ e }: { e: BootEntry }) {
  const badges = [];
  if (e.isCurrent) badges.push(<Badge key="cur" kind="ok" title="Confirmada pelo identificador de inicialização informado pelo Windows">Em uso</Badge>);
  if (e.isDefault) badges.push(<Badge key="def" kind="neutral">Padrão</Badge>);
  if (e.menuPosition !== null) badges.push(<Badge key="menu" kind="neutral">Menu nº {e.menuPosition}</Badge>);
  if (e.inToolsMenu) badges.push(<Badge key="tools" kind="neutral">Ferramentas</Badge>);
  if (e.firmwarePosition !== null) badges.push(<Badge key="fw" kind="neutral">Firmware nº {e.firmwarePosition}</Badge>);
  if (e.kind === "firmware") badges.push(<Badge key="uefi" kind="warn" title="Entrada mantida pelo firmware (NVRAM)">UEFI</Badge>);
  if (badges.length === 0) badges.push(<Badge key="out" kind="pending">Fora dos menus</Badge>);
  return <span className="boot-badges">{badges}</span>;
}

export function BootEntriesTable({ report }: { report: BcdReport | null }) {
  const rows = report?.status === "ok" ? report.entries : [];
  const empty =
    report === null
      ? { title: "Nenhuma entrada lida", body: 'Clique em "Carregar lista" para consultar o BCD (somente leitura).' }
      : report.status === "needsAdmin"
        ? { title: "Requer administrador", body: "O Windows não permite ler o BCD sem privilégios de administrador. Nenhuma entrada é exibida." }
        : report.status !== "ok"
          ? { title: "BCD não lido", body: report.detail ?? "A leitura falhou. Nenhuma entrada é exibida." }
          : { title: "Nenhuma entrada encontrada", body: "O BCD foi lido, mas não contém entradas de inicialização." };

  return (
    <div className="data-table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Identificador</th>
            <th>Descrição</th>
            <th>Tipo</th>
            <th>Caminho</th>
            <th>Situação</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr className="data-table__empty">
              <td colSpan={5}>
                <EmptyState icon="boot" title={empty.title}>
                  {empty.body}
                </EmptyState>
              </td>
            </tr>
          ) : (
            rows.map((e) => (
              <tr key={e.id} className={e.isCurrent ? "is-current" : undefined}>
                <td>
                  {e.alias && <div className="boot-alias mono">{e.alias}</div>}
                  <div className="boot-id mono">{e.id}</div>
                </td>
                <td>{e.description ?? <span className="boot-na">Sem descrição</span>}</td>
                <td>{e.kindLabel}</td>
                <td className="mono">{e.path ?? e.systemRoot ?? <span className="boot-na">Não informado</span>}</td>
                <td>
                  <Situation e={e} />
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
