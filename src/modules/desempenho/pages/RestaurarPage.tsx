import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../../core/components/common/ConfirmDialog";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { createRestorePoint, listRestorePoints, openSystemRestore, readHistory, revertChanges, type Change, type RestorePointInfo } from "../api";
import { AdminNotice, DesktopOnly, ErrorNotice, useFeatureLog } from "../shared";
import { KIND_LABEL } from "../view";

/** F9 — Histórico das alterações do módulo, restauração seletiva, pontos de restauração e Restauração do Sistema. */
export function RestaurarPage() {
  const { runtime } = useCurrentFeature();
  const desktop = runtime === "tauri";
  const log = useFeatureLog();
  const [history, setHistory] = useState<Change[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState<"load" | "revert" | "point" | "points" | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [points, setPoints] = useState<RestorePointInfo[] | null>(null);
  const [pointMsg, setPointMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    setBusy("load");
    setError(null);
    const r = await readHistory();
    setBusy(null);
    if (r.status !== "ok") return setError(log.failure("Histórico", r));
    setHistory(r.value);
    setSelected([]);
  };

  useEffect(() => {
    if (desktop) void load();
  }, [desktop]);

  const revert = async () => {
    setConfirm(false);
    setBusy("revert");
    setError(null);
    const before = history ?? [];
    log.info(`Restaurando ${selected.length} alteração(ões)…`);
    const r = await revertChanges(selected);
    setBusy(null);
    if (r.status !== "ok") return setError(log.failure("Restaurar", r));
    setHistory(r.value);
    const done = r.value.filter((c) => selected.includes(c.id) && c.reverted && !before.find((b) => b.id === c.id)?.reverted).length;
    if (done === selected.length) log.success(`${done} alteração(ões) restaurada(s).`);
    else log.warning(`${done} de ${selected.length} restaurada(s). Veja os detalhes no registro.`);
    setSelected([]);
  };

  const point = async () => {
    setBusy("point");
    setPointMsg(null);
    log.info("Criando ponto de restauração (pode levar alguns minutos)…");
    const r = await createRestorePoint();
    setBusy(null);
    if (r.status !== "ok") {
      setPointMsg({ ok: false, text: log.failure("Ponto de restauração", r) });
      return;
    }
    setPointMsg({ ok: r.value.status === "created", text: r.value.message });
    if (r.value.status === "created") log.success(r.value.message);
    else log.warning(r.value.message);
    void load();
  };

  const loadPoints = async () => {
    setBusy("points");
    const r = await listRestorePoints();
    setBusy(null);
    if (r.status !== "ok") return setPointMsg({ ok: false, text: log.failure("Pontos de restauração", r) });
    setPoints(r.value);
  };

  const openRstrui = async () => {
    const r = await openSystemRestore();
    if (r.status === "ok") log.info("Restauração do Sistema (rstrui.exe) aberta.");
    else setPointMsg({ ok: false, text: log.failure("Abrir Restauração do Sistema", r) });
  };

  const revertable = (history ?? []).filter((c) => c.revertable && !c.reverted);
  const sorted = [...(history ?? [])].sort((a, b) => b.atMs - a.atMs);

  return (
    <div className="stack">
      <DesktopOnly />
      <AdminNotice what="Sem administrador, serviços, itens de inicialização de todos os usuários e pontos de restauração não podem ser restaurados ou criados." />

      <Panel
        title="Histórico de alterações"
        icon="clock"
        badge={history ? <Badge kind="real">{history.length} registro(s)</Badge> : undefined}
        actions={
          <>
            <button type="button" className="btn btn-sm" onClick={() => void load()} disabled={!desktop || busy !== null}>
              <Icon name="refresh" size={13} />
              Atualizar
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setConfirm(true)} disabled={!desktop || busy !== null || selected.length === 0}>
              <Icon name="refresh" size={13} />
              {busy === "revert" ? "Restaurando…" : `Restaurar selecionados (${selected.length})`}
            </button>
          </>
        }
      >
        <div className="stack">
          <ErrorNotice message={error} />
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      className="checkbox"
                      aria-label="Selecionar todos os restauráveis"
                      checked={revertable.length > 0 && selected.length === revertable.length}
                      onChange={(e) => setSelected(e.target.checked ? revertable.map((c) => c.id) : [])}
                      disabled={revertable.length === 0}
                    />
                  </th>
                  <th>Data</th>
                  <th>Tipo</th>
                  <th>Alteração</th>
                  <th>Antes → depois</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {sorted.length === 0 ? (
                  <tr className="data-table__empty">
                    <td colSpan={6}>{busy === "load" ? "Lendo…" : history ? "Nenhuma alteração registrada ainda." : desktop ? "—" : "Disponível apenas no aplicativo desktop."}</td>
                  </tr>
                ) : (
                  sorted.map((c) => {
                    const can = c.revertable && !c.reverted;
                    return (
                      <tr key={c.id} className={c.reverted ? "perf-row is-off" : "perf-row"}>
                        <td>
                          {can && (
                            <input
                              type="checkbox"
                              className="checkbox"
                              checked={selected.includes(c.id)}
                              onChange={(e) => setSelected(e.target.checked ? [...selected, c.id] : selected.filter((x) => x !== c.id))}
                              aria-label={`Selecionar ${c.label}`}
                            />
                          )}
                        </td>
                        <td className="text-small">{c.atText}</td>
                        <td>{KIND_LABEL[c.kind] ?? c.kind}</td>
                        <td>
                          {c.label}
                          {c.backupFile && <div className="mono text-small text-dim">Backup: {c.backupFile}</div>}
                        </td>
                        <td className="text-small">{c.before || c.after ? `${c.before ?? "—"} → ${c.after ?? "—"}` : "—"}</td>
                        <td>{c.reverted ? <Badge kind="neutral">Restaurada</Badge> : c.revertable ? <Badge kind="ok">Restaurável</Badge> : <Badge kind="neutral">Registro</Badge>}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <p className="text-small text-dim">
            Gravado em %ProgramData%\ToolkitTecnico\Desempenho (histórico e backups .reg). Limpezas e pontos de restauração ficam só como registro: arquivos apagados não voltam.
          </p>
        </div>
      </Panel>

      <Panel title="Pontos de restauração do Windows" icon="shield">
        <div className="stack">
          <div className="toolbar">
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void point()} disabled={!desktop || busy !== null}>
              <Icon name="shield" size={13} />
              {busy === "point" ? "Criando…" : "Criar ponto agora"}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void loadPoints()} disabled={!desktop || busy !== null}>
              <Icon name="list" size={13} />
              {busy === "points" ? "Lendo…" : "Listar pontos"}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void openRstrui()} disabled={!desktop}>
              <Icon name="external" size={13} />
              Abrir Restauração do Sistema
            </button>
          </div>
          {pointMsg && (
            <Notice variant={pointMsg.ok ? "safe" : "warn"} title={pointMsg.ok ? "Concluído." : "Atenção."}>
              {pointMsg.text}
            </Notice>
          )}
          {points && (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Nº</th>
                    <th>Descrição</th>
                    <th>Criado em</th>
                  </tr>
                </thead>
                <tbody>
                  {points.length === 0 ? (
                    <tr className="data-table__empty">
                      <td colSpan={3}>Nenhum ponto de restauração (a Restauração do Sistema pode estar desligada).</td>
                    </tr>
                  ) : (
                    points.map((p) => (
                      <tr key={p.sequence}>
                        <td>{p.sequence}</td>
                        <td>{p.description}</td>
                        <td>{p.created}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-small text-dim">Voltar o Windows inteiro para um ponto é feito pela Restauração do Sistema (rstrui), que reinicia o computador.</p>
        </div>
      </Panel>

      <ConfirmDialog
        open={confirm}
        title={`Restaurar ${selected.length} alteração(ões)?`}
        message={`Os valores anteriores serão aplicados de novo (da mais recente para a mais antiga): ${(history ?? [])
          .filter((c) => selected.includes(c.id))
          .map((c) => c.label)
          .join("; ")}.`}
        confirmLabel="Restaurar"
        icon="refresh"
        onConfirm={() => void revert()}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}
