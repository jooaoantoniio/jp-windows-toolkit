import { useState } from "react";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Panel } from "../../../core/components/feature/Panel";
import { formatBytes, formatPercent, orDash } from "../../../core/lib/format";
import { openTool } from "../../../core/lib/navigation";
import { useLog } from "../../../core/logging/LogProvider";
import { buildReport, formatDate, formatDateTime, formatUptime, reportFileName } from "../../../core/services/system/report";
import { copyReport, saveReport } from "../../../core/services/system/reportApi";
import type { SystemSnapshot } from "../../../core/services/system/types";
import { CategoryCard, UsageBar } from "./CategoryCard";
import { MemorySlotsInfo } from "./MemorySlotsInfo";
import { NetworkCategory } from "./NetworkCategory";
import { SnapshotToolbar, SourceNotice } from "./SnapshotStatus";
import { useSnapshotPage } from "./useSnapshotPage";
import "../../../core/styles/pages/sistema.css";

export function DiagnosticoSistemaPage() {
  const { snapshot, loading, refresh, demo, setDemo } = useSnapshotPage();

  return (
    <div className="stack">
      <SourceNotice snapshot={snapshot} />
      <SnapshotToolbar snapshot={snapshot} loading={loading} demo={demo} onDemoChange={setDemo} onRefresh={refresh} />

      <SystemGrid snapshot={snapshot} />

      <ReportPanel snapshot={snapshot} />

      <Panel title="Privacidade" icon="lock">
        <p className="text-dim text-small" style={{ margin: 0 }}>
          O diagnóstico lê apenas informações técnicas, sem alterar nenhuma configuração. <strong>Não são coletados:</strong>{" "}
          senhas, chave de produto do Windows, nome de usuário, números de série, endereços MAC nem arquivos pessoais.
          O diagnóstico não exige administrador. A temperatura não é lida: o Windows não a informa de forma
          confiável sem administrador ou driver próprio (use o HWMonitor, B9, nesta aba).
        </p>
      </Panel>
    </div>
  );
}

/** Copiar ou salvar o resumo do diagnóstico (só com dados reais: nunca os de demonstração). */
function ReportPanel({ snapshot }: { snapshot: SystemSnapshot | null }) {
  const logger = useLog();
  const { feature } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const [busy, setBusy] = useState(false);
  const real = snapshot?.source === "real";
  const reason = real ? undefined : "Disponível apenas com dados reais lidos do computador.";

  const copy = async () => {
    if (!snapshot) return;
    const r = await copyReport(buildReport(snapshot));
    if (r.ok) logger.success(`${prefix} Resumo do diagnóstico copiado para a área de transferência.`, { operation: feature.id });
    else logger.error(`${prefix} ${r.message}`, { operation: feature.id });
  };

  const save = async () => {
    if (!snapshot) return;
    setBusy(true);
    const r = await saveReport(buildReport(snapshot), reportFileName(snapshot));
    setBusy(false);
    if (r.status === "saved") logger.success(`${prefix} Resumo salvo em: ${r.path}`, { operation: feature.id });
    else if (r.status === "cancelled") logger.info(`${prefix} Salvamento cancelado.`, { operation: feature.id });
    else if (r.status === "error") logger.error(`${prefix} Não foi possível salvar o resumo: ${r.message}`, { operation: feature.id });
    else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
  };

  return (
    <Panel title="Resumo para a ordem de serviço" icon="file">
      <div className="toolbar">
        <span className="text-dim text-small">Texto simples com os dados acima, pronto para colar ou anexar.</span>
        <span className="toolbar__spacer" />
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copy()} disabled={!real} title={reason}>
          <Icon name="file" size={13} />
          Copiar resumo
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={!real || busy} title={reason}>
          <Icon name="download" size={13} />
          {busy ? "Aguardando…" : "Salvar como .txt"}
        </button>
      </div>
    </Panel>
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
            <dt title="Data registrada pelo Windows; uma atualização de versão pode renová-la.">Instalação</dt>
            <dd>{formatDate(w.installDate)}</dd>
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
            <MemorySlotsInfo demo={demo} />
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

      <CategoryCard title="Placa de vídeo" icon="monitor" reading={snapshot?.gpu} demo={demo}>
        {(gpus) =>
          gpus.map((g) => (
            <div key={g.name}>
              <div className="sys-card__headline">{g.name}</div>
              <dl className="kv">
                <dt>Driver</dt>
                <dd className="mono">{orDash(g.driverVersion)}</dd>
                <dt>Memória de vídeo</dt>
                <dd>{orDash(g.vramBytes, (b) => formatBytes(b, 0))}</dd>
              </dl>
            </div>
          ))
        }
      </CategoryCard>

      <CategoryCard title="Tempo ligado" icon="gauge" reading={snapshot?.uptime} demo={demo}>
        {(u) => (
          <>
            <div className="sys-card__big">{formatUptime(u.seconds)}</div>
            <span className="sys-card__muted">Desde {formatDateTime(u.bootedAt)}. Com a inicialização rápida, só reiniciar zera a contagem.</span>
          </>
        )}
      </CategoryCard>

      <CategoryCard title="Bateria" icon="battery" reading={snapshot?.battery} demo={demo}>
        {(b) => (
          <>
            <div className="sys-card__big">{orDash(b.percent, (p) => `${p}%`)}</div>
            {b.percent !== null && <UsageBar used={1 - b.percent / 100} label="Carga da bateria" />}
            <span className="sys-card__muted">
              {b.onAc === null ? "Fonte de energia desconhecida" : b.onAc ? "Na tomada" : "Na bateria"}
              {b.charging ? ", carregando" : ""}
              {b.remainingMinutes !== null && `, cerca de ${formatUptime(b.remainingMinutes * 60)} restantes`}
            </span>
            <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => openTool("bateria-info")}>
              <Icon name="battery" size={13} />
              Saúde e desgaste (Bateria Info)
            </button>
          </>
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
                Leituras que exigem administrador ficam indisponíveis nesta sessão; abra o app como administrador para liberá-las.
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
