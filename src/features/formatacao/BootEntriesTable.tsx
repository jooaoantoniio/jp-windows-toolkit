/** A3 — tabela das entradas BCD lidas. Só as entradas que passaram em TODAS as proteções podem ser selecionadas para remoção. */
import { Badge } from "../../components/feature/Badge";
import { EmptyState } from "../../components/feature/EmptyState";
import type { BcdReport, BootEntry } from "../../boot/types";

interface Selection {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  disabled: boolean;
}

function Situation({ e, selection }: { e: BootEntry; selection?: Selection }) {
  const badges = [];
  if (e.isCurrent) badges.push(<Badge key="cur" kind="ok" title="Confirmada pelo identificador de inicialização informado pelo Windows">Em uso</Badge>);
  if (e.isDefault) badges.push(<Badge key="def" kind="neutral">Padrão</Badge>);
  if (e.menuPosition !== null) badges.push(<Badge key="menu" kind="neutral">Menu nº {e.menuPosition}</Badge>);
  if (e.inToolsMenu) badges.push(<Badge key="tools" kind="neutral">Ferramentas</Badge>);
  if (e.firmwarePosition !== null) badges.push(<Badge key="fw" kind="neutral">Firmware nº {e.firmwarePosition}</Badge>);
  if (e.kind === "firmware") badges.push(<Badge key="uefi" kind="warn" title="Entrada mantida pelo firmware (NVRAM)">UEFI</Badge>);
  if (e.role === "recovery") badges.push(<Badge key="re" kind="ok" title="Ambiente de Recuperação do Windows">Recuperação (WinRE)</Badge>);
  if (e.role === "resume") badges.push(<Badge key="rs" kind="ok" title="Usada para voltar da hibernação">Hibernação</Badge>);
  if (badges.length === 0) badges.push(<Badge key="out" kind="pending">Fora dos menus</Badge>);
  return (
    <div className="boot-situation">
      <span className="boot-badges">{badges}</span>
      {e.removable ? (
        <span className="boot-protect is-removable">
          <Badge kind="neutral" title="Passou em todas as proteções: pode ser selecionada para remoção.">
            Removível
          </Badge>
          {selection && (
            <label className="check-label">
              <input
                type="radio"
                name="boot-entry-to-remove"
                className="checkbox"
                checked={selection.selectedId === e.id}
                onChange={() => selection.onSelect(e.id)}
                disabled={selection.disabled}
              />
              Selecionar para remover
            </label>
          )}
        </span>
      ) : (
        <span className="boot-protect">
          <Badge kind="error" title="Remoção bloqueada">
            Protegida
          </Badge>
          <ul className="boot-reasons">
            {e.protections.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </span>
      )}
    </div>
  );
}

export function BootEntriesTable({ report, selection }: { report: BcdReport | null; selection?: Selection }) {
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
                  <Situation e={e} selection={selection} />
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
