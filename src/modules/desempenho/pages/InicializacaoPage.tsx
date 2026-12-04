import { Fragment, useEffect, useState } from "react";
import { ConfirmDialog } from "../../../core/components/common/ConfirmDialog";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { formatBytes } from "../../../core/lib/format";
import { useSessionState, writeSessionState } from "../../../core/lib/sessionState";
import { listStartup, openStartupLocation, setStartup, type StartupEntry } from "../api";
import { AdminNotice, DesktopOnly, ErrorNotice, STARTUP_COUNT_KEY, useFeatureLog } from "../shared";
import { IMPACT, startupSummary } from "../view";

export const STARTUP_KEY = "desempenho:inicializacao";

type Filter = "todos" | "ativos" | "pesados";

/** F5 — Programas de inicialização: ativar/desativar (como o Gerenciador de Tarefas), abrir local e detalhes. Nunca exclui. */
export function InicializacaoPage() {
  const { runtime } = useCurrentFeature();
  const desktop = runtime === "tauri";
  const log = useFeatureLog();
  const [list, setList] = useSessionState<StartupEntry[] | null>(STARTUP_KEY, null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("todos");
  const [confirm, setConfirm] = useState<StartupEntry | null>(null);

  const apply = (l: StartupEntry[]) => {
    setList(l);
    writeSessionState(STARTUP_COUNT_KEY, l.filter((e) => e.enabled).length);
  };

  const load = async () => {
    setLoading(true);
    setError(null);
    const r = await listStartup();
    setLoading(false);
    if (r.status !== "ok") return setError(log.failure("Lista de inicialização", r));
    apply(r.value);
    const s = startupSummary(r.value);
    log.info(`Inicialização: ${s.enabled} ativo(s) de ${s.total}; ${s.heavy} de impacto alto; ${s.protectedCount} protegido(s).`);
  };

  useEffect(() => {
    if (desktop && list === null) void load();
  }, [desktop]);

  const toggle = async (e: StartupEntry) => {
    setConfirm(null);
    setBusy(e.id);
    setError(null);
    const want = !e.enabled;
    const r = await setStartup(e.id, want);
    setBusy(null);
    if (r.status !== "ok") return setError(log.failure(`${want ? "Ativar" : "Desativar"} ${e.name}`, r));
    apply(r.value);
    const now = r.value.find((x) => x.id === e.id);
    if (now && now.enabled === want) log.success(`${e.name}: ${want ? "ativado" : "desativado"} na inicialização (conferido). Restaurável em F9.`);
    else log.warning(`${e.name}: o Windows não confirmou a alteração.`);
  };

  const openLocation = async (e: StartupEntry) => {
    const r = await openStartupLocation(e.id);
    if (r.status === "ok") log.info(`Local aberto: ${r.value}`);
    else setError(log.failure(`Abrir local de ${e.name}`, r));
  };

  const s = list ? startupSummary(list) : null;
  const shown = (list ?? []).filter((e) => (filter === "ativos" ? e.enabled : filter === "pesados" ? e.enabled && e.impact === "alto" : true));

  return (
    <div className="stack">
      <DesktopOnly />
      <AdminNotice what="Sem administrador, só os itens deste usuário podem ser alterados (os de todos os usuários ficam só para consulta)." />

      <Panel
        title="Programas de inicialização"
        icon="power"
        badge={s ? <Badge kind={s.heavy > 0 ? "warn" : "ok"}>{s.enabled} ativos</Badge> : undefined}
        actions={
          <button type="button" className="btn btn-sm" onClick={() => void load()} disabled={!desktop || loading}>
            <Icon name="refresh" size={13} />
            {loading ? "Lendo…" : "Atualizar"}
          </button>
        }
      >
        <div className="stack">
          <ErrorNotice message={error} />
          {s && (
            <div className="perf-chips" role="tablist" aria-label="Filtro">
              {(
                [
                  ["todos", `Todos`, s.total],
                  ["ativos", "Ativos", s.enabled],
                  ["pesados", "Impacto alto", s.heavy],
                ] as const
              ).map(([id, label, n]) => (
                <button key={id} type="button" role="tab" aria-selected={filter === id} className={`perf-chip${filter === id ? " is-active" : ""}`} onClick={() => setFilter(id)}>
                  {label} <span className="perf-chip__count">{n}</span>
                </button>
              ))}
            </div>
          )}
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Programa</th>
                  <th>Fabricante</th>
                  <th>Impacto</th>
                  <th>Estado</th>
                  <th aria-label="Ações" />
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 ? (
                  <tr className="data-table__empty">
                    <td colSpan={5}>{loading ? "Lendo a inicialização…" : list ? "Nenhum item neste filtro." : desktop ? "Clique em Atualizar." : "Disponível apenas no aplicativo desktop."}</td>
                  </tr>
                ) : (
                  shown.map((e) => (
                    <Fragment key={e.id}>
                      <tr className={`perf-row${e.enabled ? "" : " is-off"}`}>
                        <td>
                          <div className="perf-name">
                            <span className="perf-name__main">{e.name}</span>
                            <span className="text-small text-dim">
                              {e.sourceLabel}
                              {!e.exists && " — arquivo não encontrado"}
                            </span>
                            {e.protected && (
                              <span>
                                <Badge kind="real" title={e.protectReason ?? undefined}>
                                  Protegido
                                </Badge>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="text-small">
                          {e.company ?? "—"}
                          {e.signed ? <div className="text-dim">Assinado</div> : e.exists ? <div className="text-dim">Sem assinatura válida</div> : null}
                        </td>
                        <td>
                          <Badge kind={IMPACT[e.impact].kind}>{IMPACT[e.impact].label}</Badge>
                        </td>
                        <td>{e.enabled ? <Badge kind="ok">Ativado</Badge> : <Badge kind="neutral">Desativado</Badge>}</td>
                        <td>
                          <div className="perf-actions">
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setOpen(open === e.id ? null : e.id)} aria-expanded={open === e.id}>
                              <Icon name="info" size={13} />
                              Detalhes
                            </button>
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => void openLocation(e)} disabled={!e.exists || !desktop} title="Abrir o local do arquivo no Explorer">
                              <Icon name="folder" size={13} />
                              Local
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => (e.enabled ? setConfirm(e) : void toggle(e))}
                              disabled={busy !== null || !desktop || (e.enabled && e.protected)}
                              title={e.enabled && e.protected ? (e.protectReason ?? "Item protegido") : undefined}
                            >
                              {busy === e.id ? "Aplicando…" : e.enabled ? "Desativar" : "Ativar"}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {open === e.id && (
                        <tr className="perf-detail">
                          <td colSpan={5}>
                            <dl className="kv">
                              <dt>Comando</dt>
                              <dd className="mono text-small">{e.command}</dd>
                              <dt>Arquivo</dt>
                              <dd className="mono text-small">{e.path ?? "—"}</dd>
                              <dt>Produto</dt>
                              <dd>
                                {e.product ?? "—"} {e.version && <span className="text-dim">v{e.version}</span>}
                              </dd>
                              <dt>Descrição</dt>
                              <dd>{e.description ?? "—"}</dd>
                              <dt>Assinatura</dt>
                              <dd>{e.signer ? `${e.signer}${e.signed ? " (válida)" : " (inválida)"}` : "—"}</dd>
                              <dt>Tamanho</dt>
                              <dd>{e.sizeBytes !== null ? formatBytes(e.sizeBytes) : "—"}</dd>
                              <dt>Escopo</dt>
                              <dd>{e.scope === "machine" ? "Todos os usuários (exige administrador para alterar)" : "Somente este usuário"}</dd>
                              {e.protectReason && (
                                <>
                                  <dt>Proteção</dt>
                                  <dd>{e.protectReason}</dd>
                                </>
                              )}
                              {e.recommendation && (
                                <>
                                  <dt>Recomendação</dt>
                                  <dd>{e.recommendation}</dd>
                                </>
                              )}
                            </dl>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Notice variant="safe" title="Nada é excluído.">
            Desativar usa o mesmo mecanismo do Gerenciador de Tarefas (o programa continua instalado e pode ser reativado). A chave é exportada para .reg antes e a alteração fica no
            histórico (F9). Antivírus, segurança, VPN, ferramentas corporativas, de suporte remoto, touchpad e áudio são protegidos.
          </Notice>
        </div>
      </Panel>

      <ConfirmDialog
        open={confirm !== null}
        title={`Desativar ${confirm?.name ?? ""} na inicialização?`}
        message={`O programa não será aberto ao ligar o Windows. Ele continua instalado e pode ser ativado de novo aqui ou restaurado pelo histórico (F9).${confirm?.recommendation ? ` ${confirm.recommendation}` : ""}`}
        confirmLabel="Desativar"
        icon="power"
        onConfirm={() => confirm && void toggle(confirm)}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
