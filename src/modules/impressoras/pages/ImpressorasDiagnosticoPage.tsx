import { useState } from "react";
import { ConfirmDialog } from "../../../core/components/common/ConfirmDialog";
import { Icon, type IconName } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { EmptyState } from "../../../core/components/feature/EmptyState";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { useLog } from "../../../core/logging/LogProvider";
import { openShortcut, runQuickAction, type OpenTarget, type QuickAction } from "../printers/api";
import { assessPrinter, assessService, ERROR_STATE, overallTone, PRINTER_STATUS, SERVICE_LABEL, STATUS_PT, TONE_BADGE } from "../printers/view";
import { ActivityLog, AdminNotice, blockReason, OPERATION, usePrinters, useStepLogger } from "./shared";
import "../../../core/styles/pages/sistema.css";
import "./impressoras.css";

interface QuickDef {
  id: QuickAction;
  label: string;
  icon: IconName;
  hint: string;
  admin: boolean;
  needsPrinter: boolean;
  /** Texto da confirmação; sem texto, executa direto. */
  confirm?: string;
}

const QUICK: QuickDef[] = [
  { id: "clear-queue", label: "Limpar fila travada", icon: "trash", hint: "Para o Spooler, apaga os arquivos da pasta spool\\PRINTERS e inicia de novo. É a correção mais comum.", admin: true, needsPrinter: false, confirm: "O Spooler será parado e TODOS os trabalhos na fila de TODAS as impressoras serão apagados (só os arquivos da fila, nunca a pasta). Depois o Spooler volta a funcionar. Continuar?" },
  { id: "restart-spooler", label: "Reiniciar Spooler", icon: "refresh", hint: "Para e inicia o serviço Spooler de Impressão e confirma que voltou a funcionar.", admin: true, needsPrinter: false },
  { id: "cancel-jobs", label: "Cancelar trabalhos", icon: "close", hint: "Cancela os trabalhos na fila da impressora selecionada.", admin: true, needsPrinter: true, confirm: "Cancelar todos os trabalhos na fila da impressora selecionada?" },
  { id: "set-online", label: "Tirar do modo offline", icon: "power", hint: "Desmarca \"Usar impressora offline\" da impressora selecionada.", admin: true, needsPrinter: true },
  { id: "disable-snmp", label: "Desativar SNMP da porta", icon: "network", hint: "Desativa o status SNMP da porta TCP/IP (causa comum de impressora ligada que aparece \"offline\") e reinicia o Spooler.", admin: true, needsPrinter: true, confirm: "Desativar o status SNMP da porta TCP/IP da impressora selecionada? O Spooler será reiniciado." },
  { id: "test-page", label: "Imprimir página de teste", icon: "file", hint: "Envia a página de teste do Windows para a impressora selecionada.", admin: false, needsPrinter: true },
  { id: "set-default", label: "Definir como padrão", icon: "checkCircle", hint: "Torna a impressora selecionada a padrão deste usuário.", admin: false, needsPrinter: true },
];

const SHORTCUTS: { id: OpenTarget; label: string; icon: IconName }[] = [
  { id: "devices", label: "Dispositivos e Impressoras", icon: "device" },
  { id: "printmanagement", label: "Gerenciamento de Impressão", icon: "settings" },
  { id: "services", label: "Serviços (services.msc)", icon: "wrench" },
  { id: "spool", label: "Pasta do spool", icon: "folder" },
];

export function ImpressorasDiagnosticoPage() {
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const logger = useLog();
  const desktop = runtime === "tauri";
  const { scanState, report, scan, nets, testNetwork, testing, selected, setSelected } = usePrinters(prefix);
  const logSteps = useStepLogger(prefix);
  const [busy, setBusy] = useState<QuickAction | null>(null);
  const [confirm, setConfirm] = useState<QuickDef | null>(null);
  const [lastMsg, setLastMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const scanAll = async () => {
    const s = await scan();
    if (s) await testNetwork(s);
  };

  const run = async (def: QuickDef) => {
    setConfirm(null);
    setBusy(def.id);
    setLastMsg(null);
    const r = logSteps(def.label, await runQuickAction(def.id, def.needsPrinter ? (selected ?? undefined) : undefined));
    setBusy(null);
    if (r) {
      const extra = r.data.removed !== undefined ? ` ${r.data.removed} arquivo(s) removido(s).` : r.data.count !== undefined ? ` ${r.data.count} item(ns).` : "";
      setLastMsg({ ok: r.ok, text: r.ok ? `${def.label}: concluído.${extra}` : `${def.label}: ${r.steps.filter((s) => s.level === "error").map((s) => s.message).join(" ") || "não foi concluído."}` });
      await scan();
    } else setLastMsg({ ok: false, text: `${def.label}: não foi executado. Veja o registro de atividades.` });
  };

  const open = async (id: OpenTarget, label: string) => {
    const r = await openShortcut(id);
    if (r.status === "ok") logger.info(`${prefix} Aberto: ${r.value}.`, { operation: OPERATION });
    else logger.warning(`${prefix} ${label}: ${r.message}`, { operation: OPERATION });
  };

  const tone = report ? overallTone(report, nets) : null;
  const selectedPrinter = report?.printers.find((p) => p.name === selected) ?? null;

  return (
    <div className="stack">
      <AdminNotice report={report} />

      <Panel
        title="Diagnóstico"
        icon="search"
        badge={tone ? <Badge kind={TONE_BADGE[tone]}>{tone === "ok" ? "Tudo OK" : tone === "warn" ? "Atenção" : tone === "error" ? "Com problemas" : "—"}</Badge> : <Badge kind="pending">Não escaneado</Badge>}
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void scanAll()} disabled={!desktop || scanState.status === "loading" || testing}>
            <Icon name="refresh" size={13} />
            {scanState.status === "loading" ? "Escaneando…" : testing ? "Testando a rede…" : "Escanear impressoras"}
          </button>
        }
      >
        <div className="stack">
          {!desktop && (
            <Notice variant="info" title="Disponível apenas no aplicativo desktop.">
              No navegador nenhuma impressora é lida.
            </Notice>
          )}
          {scanState.status === "error" && (
            <Notice variant="warn" title="Não foi possível escanear.">
              {scanState.message}
            </Notice>
          )}

          {report && (
            <ul className="printer-services" aria-label="Serviços de impressão">
              {report.services.map((s) => {
                const t = assessService(s);
                return (
                  <li key={s.name} className={`printer-service is-${t}`} title={`${s.displayName ?? s.name} — início: ${s.startType ?? "?"}`}>
                    <span className="printer-service__dot" aria-hidden="true" />
                    <span className="printer-service__name">{SERVICE_LABEL[s.name] ?? s.name}</span>
                    <span className="printer-service__status">{STATUS_PT[s.status] ?? s.status}</span>
                  </li>
                );
              })}
              {report.spoolFiles !== null && (
                <li className={`printer-service is-${report.spoolFiles > 0 ? "warn" : "ok"}`}>
                  <span className="printer-service__dot" aria-hidden="true" />
                  <span className="printer-service__name">Arquivos no spool</span>
                  <span className="printer-service__status">{report.spoolFiles}</span>
                </li>
              )}
            </ul>
          )}

          <div className="data-table-wrap">
            <table className="data-table printer-table">
              <thead>
                <tr>
                  <th aria-label="Selecionar" />
                  <th>Impressora</th>
                  <th>Driver</th>
                  <th>Porta / IP</th>
                  <th>Tipo</th>
                  <th>Fila</th>
                  <th>Rede</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {!report || report.printers.length === 0 ? (
                  <tr className="data-table__empty">
                    <td colSpan={8}>
                      <EmptyState icon="printer" title={report ? "Nenhuma impressora instalada" : "Impressoras não escaneadas"}>
                        {report ? "Use \"Adicionar impressora por IP\" em Correções avançadas." : desktop ? 'Clique em "Escanear impressoras". A leitura não precisa de administrador.' : "Disponível apenas no aplicativo desktop."}
                      </EmptyState>
                    </td>
                  </tr>
                ) : (
                  report.printers.map((p) => {
                    const net = nets.find((n) => n.ip === p.ip);
                    const a = assessPrinter(p, net);
                    const err = p.errorState === null ? null : ERROR_STATE[p.errorState];
                    const statusText = p.workOffline ? "Offline (modo offline)" : p.printerStatus === 7 ? "Offline" : err && err.tone !== "ok" ? err.label : p.printerStatus !== null ? (PRINTER_STATUS[p.printerStatus] ?? p.status ?? "—") : (p.status ?? "—");
                    const id = `printer-${p.name}`;
                    return (
                      <tr key={p.name} className={`printer-row is-${a.tone}${selected === p.name ? " is-selected" : ""}`} onClick={() => setSelected(p.name)}>
                        <td>
                          <input type="radio" name="printer-select" id={id} checked={selected === p.name} onChange={() => setSelected(p.name)} aria-label={`Selecionar ${p.name}`} />
                        </td>
                        <td>
                          <label htmlFor={id} className="printer-row__name">
                            {p.name}
                          </label>
                          {p.isDefault && <Badge kind="real">Padrão</Badge>}
                        </td>
                        <td className="text-small">{p.driver ?? "—"}</td>
                        <td className="mono text-small">
                          {p.port ?? "—"}
                          {(p.ip ?? p.host) && <div className="text-dim">{p.ip ?? p.host}</div>}
                          {p.snmp && <div className="text-dim">SNMP ativo</div>}
                        </td>
                        <td className="text-small">{p.network ? "De rede (compartilhada)" : p.ip ? "TCP/IP" : "Local/USB"}{p.shared && <div className="text-dim">Compartilhada</div>}</td>
                        <td>{p.jobs.total === 0 ? <span className="text-dim">Vazia</span> : <Badge kind={p.jobs.problem > 0 ? "error" : "warn"}>{p.jobs.total}{p.jobs.problem > 0 ? ` (${p.jobs.problem} travado)` : ""}</Badge>}</td>
                        <td className="text-small">
                          {!p.ip ? (
                            <span className="text-dim">—</span>
                          ) : !net ? (
                            <span className="text-dim">{testing ? "Testando…" : "Não testado"}</span>
                          ) : (
                            <>
                              <Badge kind={net.ping ? "ok" : "error"}>Ping {net.ping ? `${net.latencyMs ?? "?"} ms` : "falhou"}</Badge>
                              <div className="printer-ports">
                                {net.ports.map((x) => (
                                  <span key={x.port} className={`printer-port is-${x.open ? "ok" : "error"}`} title={x.open ? "Porta aberta" : "Sem resposta"}>
                                    {x.port}
                                  </span>
                                ))}
                              </div>
                            </>
                          )}
                        </td>
                        <td>
                          <Badge kind={TONE_BADGE[a.tone]}>{statusText}</Badge>
                          {a.issues.length > 0 && (
                            <ul className="printer-issues">
                              {a.issues.map((i) => (
                                <li key={i}>{i}</li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </Panel>

      <Panel title="Ações rápidas" icon="rocket" badge={selectedPrinter ? <Badge kind="neutral">{selectedPrinter.name}</Badge> : <Badge kind="pending">Nenhuma selecionada</Badge>}>
        <div className="stack">
          <div className="printer-actions">
            {QUICK.map((def) => {
              const reason = blockReason(report, { admin: def.admin, printer: def.needsPrinter ? selected : undefined, busy: busy !== null });
              return (
                <button
                  key={def.id}
                  type="button"
                  className={`printer-action${def.id === "clear-queue" ? " is-main" : ""}`}
                  disabled={!desktop || reason !== undefined}
                  title={reason ?? def.hint}
                  onClick={() => (def.confirm ? setConfirm(def) : void run(def))}
                  aria-busy={busy === def.id}
                >
                  <Icon name={def.icon} size={16} />
                  <span className="printer-action__label">{busy === def.id ? "Executando…" : def.label}</span>
                  <span className="printer-action__hint">{def.hint}</span>
                </button>
              );
            })}
          </div>
          {lastMsg && (
            <Notice variant={lastMsg.ok ? "safe" : "warn"} title={lastMsg.ok ? "Ação concluída." : "Ação não concluída."}>
              {lastMsg.text}
            </Notice>
          )}
          <div className="toolbar printer-shortcuts">
            <span className="text-dim text-small">Abrir no Windows:</span>
            {SHORTCUTS.map((s) => (
              <button key={s.id} type="button" className="btn btn-ghost btn-sm" onClick={() => void open(s.id, s.label)} disabled={!desktop}>
                <Icon name={s.icon} size={13} />
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </Panel>

      <ActivityLog />

      <ConfirmDialog
        open={confirm !== null}
        icon="alert"
        title={confirm?.label ?? ""}
        message={confirm?.confirm ?? ""}
        confirmLabel={confirm?.label ?? "Continuar"}
        danger={confirm?.id === "clear-queue"}
        onConfirm={() => confirm && void run(confirm)}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
