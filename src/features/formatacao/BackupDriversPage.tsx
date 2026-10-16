import { useMemo, useState } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { DestinationField } from "../../components/feature/DestinationField";
import { EmptyState } from "../../components/feature/EmptyState";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import { validateDestinationPath } from "../../lib/validation/destinationPath";
import "./formatacao.css";

/** Formato esperado dos dados que o backend fornecerá no futuro. */
export interface DriverInfo {
  id: string;
  device: string;
  className: string;
  provider: string;
  version: string;
  date: string;
  /** Drivers fornecidos pela própria Microsoft costumam ser reinstalados com o Windows. */
  isMicrosoft: boolean;
}

export function BackupDriversPage() {
  // Lista vazia até a integração com o backend: nenhum dado é inventado.
  const [drivers] = useState<DriverInfo[]>([]);
  const [loaded] = useState(false);
  const [query, setQuery] = useState("");
  const [thirdPartyOnly, setThirdPartyOnly] = useState(true);
  const [destination, setDestination] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return drivers.filter(
      (d) =>
        (!thirdPartyOnly || !d.isMicrosoft) &&
        (!q || [d.device, d.className, d.provider].some((v) => v.toLowerCase().includes(q))),
    );
  }, [drivers, query, thirdPartyOnly]);

  const destinationValid = destination.trim() !== "" && validateDestinationPath(destination).valid;

  return (
    <div className="stack">
      <Notice variant="safe" title="Nenhum driver é lido ou exportado nesta versão.">
        A tela mostra como a lista e a exportação vão funcionar quando integradas ao sistema.
      </Notice>

      <Panel
        title="Drivers instalados"
        icon="chip"
        badge={<Badge kind="pending">Integração pendente</Badge>}
        actions={
          <PendingAction size="sm" icon="refresh" label="Carregar lista" reason="listagem de drivers ainda não implementada." />
        }
      >
        <div className="stack">
          <div className="toolbar">
            <div className="search-input">
              <Icon name="search" size={14} />
              <input
                className="input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filtrar por dispositivo, classe ou fabricante"
                aria-label="Filtrar drivers"
              />
            </div>
            <label className="check-label">
              <input
                type="checkbox"
                className="checkbox"
                checked={thirdPartyOnly}
                onChange={(e) => setThirdPartyOnly(e.target.checked)}
              />
              Somente drivers de terceiros
            </label>
          </div>

          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Dispositivo</th>
                  <th>Classe</th>
                  <th>Fabricante</th>
                  <th>Versão</th>
                  <th>Data</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr className="data-table__empty">
                    <td colSpan={5}>
                      <EmptyState icon="chip" title={loaded ? "Nenhum driver corresponde ao filtro" : "Lista não carregada"}>
                        {loaded
                          ? "Ajuste o filtro para ver mais resultados."
                          : "A leitura dos drivers instalados ainda não foi implementada."}
                      </EmptyState>
                    </td>
                  </tr>
                ) : (
                  filtered.map((d) => (
                    <tr key={d.id}>
                      <td>{d.device}</td>
                      <td>{d.className}</td>
                      <td>{d.provider}</td>
                      <td className="mono">{d.version}</td>
                      <td>{d.date}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </Panel>

      <div className="grid-2">
        <Panel title="Destino" icon="folder">
          <DestinationField value={destination} onChange={setDestination} />
        </Panel>

        <Panel title="Resumo" icon="report">
          <dl className="kv">
            <dt>Drivers</dt>
            <dd>{loaded ? `${filtered.length} selecionados` : "Lista não carregada"}</dd>
            <dt>Destino</dt>
            <dd>
              {destination.trim() ? (
                <>
                  <span className="mono">{destination.trim()}</span>{" "}
                  {destinationValid ? <Badge kind="ok">Válido</Badge> : <Badge kind="warn">Inválido</Badge>}
                </>
              ) : (
                "Não definido"
              )}
            </dd>
            <dt>Formato</dt>
            <dd>Pastas com os pacotes de driver (.inf e arquivos relacionados)</dd>
          </dl>
          <div className="toolbar panel-footer">
            <span className="toolbar__spacer" />
            <PendingAction label="Exportar drivers" icon="download" reason="exportação de drivers ainda não implementada." />
          </div>
        </Panel>
      </div>
    </div>
  );
}
