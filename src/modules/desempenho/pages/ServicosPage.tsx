import { useState } from "react";
import { ConfirmDialog } from "../../../core/components/common/ConfirmDialog";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { useSessionState } from "../../../core/lib/sessionState";
import { listServices, SERVICE_CATEGORIES, setServiceStart, type ServiceCategory, type ServiceInfo, type StartType } from "../api";
import { AdminNotice, DesktopOnly, ErrorNotice, useFeatureLog } from "../shared";
import { CATEGORY_HINT, CATEGORY_LABEL, START_LABEL, STATE_LABEL } from "../view";

type Settable = Exclude<StartType, "unknown">;
const SETTABLE: Settable[] = ["auto", "delayed-auto", "demand", "disabled"];

/** F6 — Serviços por categoria. Só os opcionais podem ser alterados, um a um, com confirmação e restauração. */
export function ServicosPage() {
  const { runtime } = useCurrentFeature();
  const desktop = runtime === "tauri";
  const log = useFeatureLog();
  const [list, setList] = useSessionState<ServiceInfo[] | null>("desempenho:servicos", null);
  const [category, setCategory] = useSessionState<ServiceCategory>("desempenho:servicos-cat", "opcionais");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Record<string, Settable>>({});
  const [confirm, setConfirm] = useState<{ svc: ServiceInfo; start: Settable } | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const r = await listServices();
    setLoading(false);
    if (r.status !== "ok") return setError(log.failure("Lista de serviços", r));
    setList(r.value);
    setPending({});
    log.info(`Serviços: ${r.value.length} lidos, ${r.value.filter((s) => s.changeable).length} opcionais alteráveis.`);
  };

  const apply = async (svc: ServiceInfo, start: Settable) => {
    setConfirm(null);
    setBusy(svc.name);
    setError(null);
    const r = await setServiceStart(svc.name, start);
    setBusy(null);
    if (r.status !== "ok") return setError(log.failure(`${svc.displayName}`, r));
    setList(r.value);
    setPending((p) => {
      const rest = { ...p };
      delete rest[svc.name];
      return rest;
    });
    const now = r.value.find((s) => s.name === svc.name);
    if (now?.start === start) log.success(`${svc.displayName}: inicialização ${START_LABEL[svc.start]} → ${START_LABEL[start]} (conferido). Restaurável em F9.`);
    else log.warning(`${svc.displayName}: o Windows não confirmou a alteração.`);
  };

  const counts = Object.fromEntries(SERVICE_CATEGORIES.map((c) => [c, (list ?? []).filter((s) => s.category === c).length])) as Record<ServiceCategory, number>;
  const q = query.trim().toLowerCase();
  const shown = (list ?? []).filter((s) => s.category === category && (!q || s.name.toLowerCase().includes(q) || s.displayName.toLowerCase().includes(q)));

  return (
    <div className="stack">
      <DesktopOnly />
      <AdminNotice what="Sem administrador, os serviços podem ser consultados, mas não alterados." />
      <Panel
        title="Gerenciar Serviços"
        icon="settings"
        badge={list ? <Badge kind="real">{list.length} serviços</Badge> : undefined}
        actions={
          <button type="button" className="btn btn-sm" onClick={() => void load()} disabled={!desktop || loading}>
            <Icon name="refresh" size={13} />
            {loading ? "Lendo…" : list ? "Atualizar" : "Ler serviços"}
          </button>
        }
      >
        <div className="stack">
          <ErrorNotice message={error} />
          <div className="perf-chips" role="tablist" aria-label="Categoria">
            {SERVICE_CATEGORIES.map((c) => (
              <button key={c} type="button" role="tab" aria-selected={category === c} className={`perf-chip${category === c ? " is-active" : ""}`} onClick={() => setCategory(c)}>
                {CATEGORY_LABEL[c]} {list && <span className="perf-chip__count">{counts[c]}</span>}
              </button>
            ))}
          </div>
          <p className="text-small text-dim">{CATEGORY_HINT[category]}</p>
          <input className="input" type="search" placeholder="Filtrar por nome…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filtrar serviços" />
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Serviço</th>
                  <th>Estado</th>
                  <th>Inicialização</th>
                  <th>Impacto / recomendação</th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 ? (
                  <tr className="data-table__empty">
                    <td colSpan={4}>{loading ? "Lendo os serviços…" : list ? "Nenhum serviço nesta categoria." : desktop ? 'Clique em "Ler serviços".' : "Disponível apenas no aplicativo desktop."}</td>
                  </tr>
                ) : (
                  shown.map((s) => {
                    const want = pending[s.name] ?? (s.start === "unknown" ? "demand" : s.start);
                    return (
                      <tr key={s.name}>
                        <td>
                          <div className="perf-name">
                            <span className="perf-name__main">{s.displayName}</span>
                            <span className="mono text-small text-dim">{s.name}</span>
                            {s.description && <span className="text-small text-dim">{s.description.length > 160 ? `${s.description.slice(0, 160)}…` : s.description}</span>}
                          </div>
                        </td>
                        <td>
                          <Badge kind={s.state === "Running" ? "ok" : "neutral"}>{STATE_LABEL[s.state] ?? s.state}</Badge>
                        </td>
                        <td>
                          {s.changeable ? (
                            <div className="perf-actions" style={{ justifyContent: "flex-start" }}>
                              <select className="input perf-select" value={want} onChange={(e) => setPending({ ...pending, [s.name]: e.target.value as Settable })} disabled={busy !== null} aria-label={`Inicialização de ${s.displayName}`}>
                                {SETTABLE.map((t) => (
                                  <option key={t} value={t}>
                                    {START_LABEL[t]}
                                  </option>
                                ))}
                              </select>
                              {want !== s.start && (
                                <button type="button" className="btn btn-sm btn-primary" onClick={() => setConfirm({ svc: s, start: want })} disabled={busy !== null}>
                                  {busy === s.name ? "Aplicando…" : "Aplicar"}
                                </button>
                              )}
                            </div>
                          ) : (
                            <span>
                              {START_LABEL[s.start]} <Icon name="lock" size={12} />
                            </span>
                          )}
                        </td>
                        <td className="text-small">
                          {s.impact && <div>{s.impact}</div>}
                          <div className="text-dim">{s.recommendation}</div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <Notice variant="safe" title="Nenhum serviço é desativado automaticamente.">
            Essenciais, segurança, rede, corporativos e os demais do Windows ficam só para consulta. Nos opcionais, cada alteração pede confirmação, guarda o tipo anterior no histórico
            e pode ser restaurada na tela Restaurar Configurações (F9).
          </Notice>
        </div>
      </Panel>
      <ConfirmDialog
        open={confirm !== null}
        title={`Alterar ${confirm?.svc.displayName ?? ""}?`}
        message={confirm ? `Inicialização: ${START_LABEL[confirm.svc.start]} → ${START_LABEL[confirm.start]}. ${confirm.svc.recommendation} O valor anterior fica no histórico (F9) para restaurar.` : ""}
        confirmLabel="Alterar"
        icon="settings"
        danger={confirm?.start === "disabled"}
        onConfirm={() => confirm && void apply(confirm.svc, confirm.start)}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
