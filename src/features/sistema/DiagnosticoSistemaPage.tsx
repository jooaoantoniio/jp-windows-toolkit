import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { Panel } from "../../components/feature/Panel";
import { formatBytes, formatPercent, orDash } from "../../lib/format";
import type { SystemSnapshot } from "../../system/types";
import { CategoryCard, UsageBar } from "./CategoryCard";
import { NetworkCategory } from "./NetworkCategory";
import { SnapshotToolbar, SourceNotice } from "./SnapshotStatus";
import { useSnapshotPage } from "./useSnapshotPage";
import "./sistema.css";

export function DiagnosticoSistemaPage() {
  const { snapshot, loading, refresh, demo, setDemo } = useSnapshotPage();

  return (
    <div className="stack">
      <SourceNotice snapshot={snapshot} />
      <SnapshotToolbar snapshot={snapshot} loading={loading} demo={demo} onDemoChange={setDemo} onRefresh={refresh} />

      <SystemGrid snapshot={snapshot} />

      <Panel title="Privacidade" icon="lock">
        <p className="text-dim text-small" style={{ margin: 0 }}>
          O diagnóstico lê apenas informações técnicas, sem alterar nenhuma configuração. <strong>Não são coletados:</strong>{" "}
          senhas, chave de produto do Windows, nome de usuário, números de série, endereços MAC nem arquivos pessoais.
          Nenhuma elevação de privilégio é solicitada.
        </p>
      </Panel>
    </div>
  );
}

function SystemGrid({ snapshot }: { snapshot: SystemSnapshot | null }) {
  const demo = snapshot?.source === "demo";

  return (
    <div className="sys-grid">
      <CategoryCard title="Windows" icon="monitor" reading={snapshot?.windows} demo={demo}>
        {(w) => (
          <dl className="kv">
            <dt>Produto</dt>
            <dd>{w.productName}</dd>
            <dt>Edição</dt>
            <dd>{orDash(w.edition)}</dd>
            <dt>Versão</dt>
            <dd>{orDash(w.displayVersion)}</dd>
            <dt>Build</dt>
            <dd className="mono">{orDash(w.build)}</dd>
            <dt>Arquitetura</dt>
            <dd>{orDash(w.architecture)}</dd>
          </dl>
        )}
      </CategoryCard>

      <CategoryCard title="Processador" icon="chip" reading={snapshot?.cpu} demo={demo}>
        {(c) => (
          <>
            <div className="sys-card__headline">{c.name}</div>
            <dl className="kv">
              <dt>Núcleos físicos</dt>
              <dd>{orDash(c.physicalCores)}</dd>
              <dt>Threads</dt>
              <dd>{orDash(c.logicalCores)}</dd>
              <dt>Clock base</dt>
              <dd>{orDash(c.baseClockMhz, (mhz) => `${(mhz / 1000).toLocaleString("pt-BR")} GHz`)}</dd>
            </dl>
          </>
        )}
      </CategoryCard>

      <CategoryCard title="Memória RAM" icon="apps" reading={snapshot?.memory} demo={demo}>
        {(m) => (
          <>
            <div className="sys-card__big">{formatBytes(m.totalBytes)}</div>
            {m.availableBytes === null ? (
              <span className="sys-card__muted">Uso atual não informado.</span>
            ) : (
              <>
                <UsageBar used={1 - m.availableBytes / m.totalBytes} label="Memória em uso" />
                <span className="sys-card__muted">
                  {formatBytes(m.availableBytes)} disponíveis ({formatPercent(m.availableBytes / m.totalBytes)})
                </span>
              </>
            )}
          </>
        )}
      </CategoryCard>

      <CategoryCard title="Placa-mãe" icon="chip" reading={snapshot?.motherboard} demo={demo}>
        {(b) => (
          <dl className="kv">
            <dt>Fabricante</dt>
            <dd>{orDash(b.manufacturer)}</dd>
            <dt>Modelo</dt>
            <dd>{orDash(b.product)}</dd>
          </dl>
        )}
      </CategoryCard>

      <CategoryCard title="Nome do computador" icon="desktop" reading={snapshot?.computerName} demo={demo}>
        {(name) => <div className="sys-card__big">{name}</div>}
      </CategoryCard>

      <CategoryCard title="Administrador" icon="shield" reading={snapshot?.privileges} demo={demo}>
        {(p) =>
          p.isElevated ? (
            <>
              <Badge kind="warn">Executando como administrador</Badge>
              <p className="sys-card__muted">O app tem privilégios elevados nesta sessão.</p>
            </>
          ) : (
            <>
              <Badge kind="neutral">Sem privilégios de administrador</Badge>
              <p className="sys-card__muted">
                Leituras que exigem administrador ficarão indisponíveis. O app não solicita elevação nesta etapa.
              </p>
            </>
          )
        }
      </CategoryCard>

      <CategoryCard title="Discos" icon="disk" reading={snapshot?.disks} demo={demo} wide>
        {(disks) =>
          disks.length === 0 ? (
            <span className="sys-card__muted">Nenhum disco informado.</span>
          ) : (
            <ul className="sys-rows">
              {disks.map((d) => (
                <li key={d.id}>
                  <Icon name="disk" size={15} />
                  <span className="sys-rows__main">{orDash(d.model)}</span>
                  <Badge kind="neutral">{d.mediaType}</Badge>
                  <span className="sys-rows__meta">{orDash(d.busType)}</span>
                  <span className="sys-rows__value">{formatBytes(d.sizeBytes, 0)}</span>
                </li>
              ))}
            </ul>
          )
        }
      </CategoryCard>

      <CategoryCard title="Espaço livre" icon="gauge" reading={snapshot?.volumes} demo={demo} wide>
        {(volumes) =>
          volumes.length === 0 ? (
            <span className="sys-card__muted">Nenhuma unidade informada.</span>
          ) : (
            <ul className="sys-volumes">
              {volumes.map((v) => (
                <li key={v.mountPoint}>
                  <div className="sys-volumes__head">
                    <strong>{v.mountPoint}</strong>
                    <span>{orDash(v.label)}</span>
                    {v.isSystem && <Badge kind="ok">Sistema</Badge>}
                    <span className="sys-rows__meta">{orDash(v.fileSystem)}</span>
                    <span className="sys-volumes__free">
                      {formatBytes(v.freeBytes)} livres de {formatBytes(v.totalBytes)}
                    </span>
                  </div>
                  <UsageBar used={1 - v.freeBytes / v.totalBytes} label={`Ocupação da unidade ${v.mountPoint}`} />
                </li>
              ))}
            </ul>
          )
        }
      </CategoryCard>

      <NetworkCategory reading={snapshot?.network} demo={demo} />
    </div>
  );
}
