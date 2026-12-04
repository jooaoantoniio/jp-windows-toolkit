import { useState } from "react";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { formatBytes } from "../../../core/lib/format";
import { openTool } from "../../../core/lib/navigation";
import { useSessionState } from "../../../core/lib/sessionState";
import { readPendingUpdates, runDiagnosis, type Diagnosis, type PendingUpdates, type ProcessUse } from "../api";
import { AdminNotice, Bar, DesktopOnly, ErrorNotice, useFeatureLog } from "../shared";
import { bytesText, formatUptime, LEVEL_BADGE, LEVEL_LABEL, pctText, RATING_BADGE } from "../view";

export const DIAG_KEY = "desempenho:diagnostico";

const TOOL_LABEL: Record<string, string> = {
  "desempenho-limpeza": "Limpeza de Sistema (F4)",
  "desempenho-inicializacao": "Inicialização (F5)",
  "desempenho-otimizacao": "Otimização Automática (F2)",
  "saude-hd": "Saúde do HD (B7)",
  "limpeza-turbo": "Limpeza / Otimização (C1)",
};

/** F1 — Diagnóstico completo (somente leitura) com nota, problemas e recomendações. */
export function DiagnosticoPage() {
  const { runtime } = useCurrentFeature();
  const desktop = runtime === "tauri";
  const log = useFeatureLog();
  const [diag, setDiag] = useSessionState<Diagnosis | null>(DIAG_KEY, null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updates, setUpdates] = useState<PendingUpdates | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  const run = async () => {
    setRunning(true);
    setError(null);
    log.info("Diagnóstico completo iniciado (somente leitura; leva de 10 a 40 segundos).");
    const r = await runDiagnosis();
    setRunning(false);
    if (r.status !== "ok") return setError(log.failure("Diagnóstico", r));
    setDiag(r.value);
    const a = r.value.assessment;
    log.success(`Diagnóstico concluído: ${a.label} (${a.score}/100), ${a.findings.filter((f) => f.level !== "ok").length} ponto(s) de atenção.`);
  };

  const checkUpdates = async () => {
    setCheckingUpdates(true);
    const r = await readPendingUpdates();
    setCheckingUpdates(false);
    if (r.status !== "ok") return void log.failure("Atualizações pendentes", r);
    setUpdates(r.value);
    log.info(r.value.count === null ? `Atualizações: ${r.value.note ?? "não foi possível identificar."}` : `Atualizações pendentes (já baixadas/conhecidas): ${r.value.count}.`);
  };

  const d = diag;
  const a = d?.assessment;
  const ramUsedPct = d?.ramTotalBytes && d.ramFreeBytes !== null ? 100 - (d.ramFreeBytes / d.ramTotalBytes) * 100 : null;

  return (
    <div className="stack">
      <DesktopOnly />
      <AdminNotice what="Sem administrador, a integridade do Windows (DISM) não é verificada e alguns dados de segurança podem faltar." />

      <Panel
        title="Diagnóstico Completo"
        icon="gauge"
        badge={a ? <Badge kind={RATING_BADGE[a.rating]}>{a.label}</Badge> : <Badge kind="pending">Não executado</Badge>}
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void run()} disabled={!desktop || running}>
            <Icon name={running ? "clock" : "refresh"} size={13} />
            {running ? "Diagnosticando…" : d ? "Diagnosticar de novo" : "Executar diagnóstico"}
          </button>
        }
      >
        <div className="stack">
          <ErrorNotice message={error} />
          {!d && !error && <p className="text-dim">O diagnóstico só lê o computador: hardware, uso, discos, processos, serviços, inicialização, segurança, energia e integridade. Nada é alterado.</p>}
          {d && a && (
            <>
              <div className="perf-score">
                <div className={`perf-score__ring is-${a.rating}`} style={{ ["--p" as string]: a.score }}>
                  <span>{a.score}</span>
                </div>
                <div>
                  <p className="perf-score__label">{a.label}</p>
                  <div className="text-dim text-small">
                    {d.computer} — {d.os}
                    {d.osBuild ? ` (build ${d.osBuild})` : ""} — lido em {new Date(d.readAtMs).toLocaleString("pt-BR")}
                  </div>
                </div>
              </div>
              <ul className="perf-findings">
                {a.findings.map((f, i) => (
                  <li key={i} className={`perf-finding is-${f.level}`}>
                    <Badge kind={LEVEL_BADGE[f.level]}>{LEVEL_LABEL[f.level]}</Badge>
                    <span className="perf-finding__msg">
                      <span className="text-dim">{f.area}: </span>
                      {f.message}
                    </span>
                    {f.tool ? (
                      <button type="button" className="btn btn-sm" onClick={() => openTool(f.tool!)}>
                        <Icon name="chevronRight" size={13} />
                        {TOOL_LABEL[f.tool] ?? "Abrir"}
                      </button>
                    ) : (
                      <span />
                    )}
                    {f.recommendation && <span className="perf-finding__rec">{f.recommendation}</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </Panel>

      {d && (
        <>
          <div className="grid-2">
            <Panel title="Hardware e sistema" icon="chip">
              <dl className="kv">
                <dt>Modelo</dt>
                <dd>{d.model ?? "—"}</dd>
                <dt>Processador</dt>
                <dd>
                  {d.cpuName ?? "—"}
                  {d.cpuCores !== null && <div className="text-dim text-small">{d.cpuCores} núcleos / {d.cpuThreads ?? "?"} threads{d.cpuMhz ? ` — ${d.cpuMhz} MHz` : ""}</div>}
                </dd>
                <dt>Memória</dt>
                <dd>
                  {bytesText(d.ramTotalBytes)} — em uso {pctText(ramUsedPct)}
                  <Bar value={ramUsedPct} />
                </dd>
                <dt>Disco do sistema</dt>
                <dd>{d.systemDiskKind ?? "—"}</dd>
                <dt>Domínio / grupo</dt>
                <dd>{d.domain ?? "—"}</dd>
                <dt>Ligado há</dt>
                <dd>{formatUptime(d.uptimeSeconds)}</dd>
                <dt>Energia</dt>
                <dd>
                  {d.powerPlan ?? "—"}
                  {d.hasBattery && <div className="text-dim text-small">Notebook (com bateria)</div>}
                </dd>
              </dl>
            </Panel>
            <Panel title="Segurança e integridade" icon="shield">
              <dl className="kv">
                <dt>Defender</dt>
                <dd>{d.security.defenderRealtime === null ? "Não lido" : d.security.defenderRealtime ? <Badge kind="ok">Tempo real ligado</Badge> : <Badge kind="warn">Tempo real desligado</Badge>}</dd>
                <dt>Definições</dt>
                <dd>{d.security.defenderSignatureAgeDays === null ? "—" : `${d.security.defenderSignatureAgeDays} dia(s)`}</dd>
                <dt>Antivírus</dt>
                <dd>{d.security.antivirus.length ? d.security.antivirus.map(([n, on]) => <div key={n}>{n} — {on ? "ativo" : "inativo"}</div>) : "—"}</dd>
                <dt>Firewall</dt>
                <dd>
                  {d.security.firewall.length
                    ? d.security.firewall.map(([n, on]) => (
                        <Badge key={n} kind={on ? "ok" : "error"}>
                          {n}: {on ? "ligado" : "desligado"}
                        </Badge>
                      ))
                    : "—"}
                </dd>
                <dt>Imagem do Windows</dt>
                <dd>{d.imageHealth ?? <span className="text-dim">Não verificada (exige administrador)</span>}</dd>
                <dt>Reinício pendente</dt>
                <dd>{d.rebootPending.length ? d.rebootPending.join(", ") : "Não"}</dd>
                <dt>Atualizações</dt>
                <dd>
                  {updates ? (
                    <>
                      {updates.count === null ? updates.note ?? "Não identificado" : `${updates.count} pendente(s)`}
                      {updates.titles.slice(0, 5).map((t) => (
                        <div key={t} className="text-dim text-small">
                          {t}
                        </div>
                      ))}
                    </>
                  ) : (
                    <button type="button" className="btn btn-sm" onClick={() => void checkUpdates()} disabled={checkingUpdates}>
                      {checkingUpdates ? "Verificando…" : "Verificar (sem baixar nada)"}
                    </button>
                  )}
                </dd>
              </dl>
            </Panel>
          </div>

          <Panel title="Discos e unidades" icon="disk">
            <div className="stack">
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Disco</th>
                      <th>Tipo</th>
                      <th>Tamanho</th>
                      <th>Saúde</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.disks.map((x, i) => (
                      <tr key={i}>
                        <td>{x.model}</td>
                        <td>{x.kind}</td>
                        <td>{bytesText(x.sizeBytes)}</td>
                        <td>{x.health ? <Badge kind={x.health === "Healthy" ? "ok" : "error"}>{x.health === "Healthy" ? "Saudável" : x.health}</Badge> : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Unidade</th>
                      <th>Sistema de arquivos</th>
                      <th>Tamanho</th>
                      <th>Livre</th>
                      <th style={{ width: "30%" }}>Uso</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.volumes.map((v) => {
                      const used = v.sizeBytes ? 100 - (v.freeBytes / v.sizeBytes) * 100 : null;
                      return (
                        <tr key={v.letter}>
                          <td>
                            {v.letter}: {v.label && <span className="text-dim">{v.label}</span>} {v.system && <Badge kind="real">Windows</Badge>}
                          </td>
                          <td>{v.fileSystem ?? "—"}</td>
                          <td>{formatBytes(v.sizeBytes)}</td>
                          <td>{formatBytes(v.freeBytes)}</td>
                          <td>
                            <Bar value={used} tone={used === null ? "ok" : used >= 90 ? "error" : used >= 80 ? "warn" : "ok"} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </Panel>

          <div className="grid-2">
            <ProcTable title="Mais CPU (amostra de 1 s)" rows={d.topCpu} cpu />
            <ProcTable title="Mais memória" rows={d.topMemory} />
          </div>

          <Panel title="Uso, serviços e inicialização" icon="list">
            <dl className="kv">
              <dt>Processos</dt>
              <dd>
                {d.processes ?? "—"}
                {d.backgroundCount !== null && <span className="text-dim"> ({d.backgroundCount} em segundo plano, sem janela)</span>}
              </dd>
              <dt>Segundo plano (mais memória)</dt>
              <dd>{d.backgroundTop.map((p) => `${p.name} (${bytesText(p.memoryBytes)})`).join(", ") || "—"}</dd>
              <dt>Serviços</dt>
              <dd>{d.servicesRunning !== null ? `${d.servicesRunning} em execução de ${d.servicesTotal ?? "?"}` : "—"}</dd>
              <dt>Automáticos parados</dt>
              <dd>{d.autoServicesStopped.length ? d.autoServicesStopped.join(", ") : "Nenhum"}</dd>
              <dt>Inicialização</dt>
              <dd>
                {d.startupEnabled ?? "—"} programa(s) ativo(s)
                {d.startupHeavy.length > 0 && <div className="text-dim text-small">Pesados: {d.startupHeavy.join(", ")}</div>}
              </dd>
            </dl>
          </Panel>
          <Notice variant="safe" title="Somente leitura.">
            Para agir, use a Otimização Automática (F2), a Limpeza (F4) ou a Inicialização (F5). O Relatório (F8) usa este diagnóstico.
          </Notice>
        </>
      )}
    </div>
  );
}

function ProcTable({ title, rows, cpu }: { title: string; rows: ProcessUse[]; cpu?: boolean }) {
  return (
    <Panel title={title} icon="chip">
      <div className="data-table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Processo</th>
              <th>PID</th>
              {cpu && <th>CPU</th>}
              <th>Memória</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr className="data-table__empty">
                <td colSpan={cpu ? 4 : 3}>Nada lido.</td>
              </tr>
            ) : (
              rows.map((p, i) => (
                <tr key={`${p.pid}-${i}`}>
                  <td>{p.name}</td>
                  <td className="mono text-small">{p.pid ?? "—"}</td>
                  {cpu && <td>{pctText(p.cpuPercent, 1)}</td>}
                  <td>{bytesText(p.memoryBytes)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
