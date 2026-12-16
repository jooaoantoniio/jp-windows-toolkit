import { useState } from "react";
import { ConfirmDialog } from "../../../core/components/common/ConfirmDialog";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { formatBytes } from "../../../core/lib/format";
import { useSessionState } from "../../../core/lib/sessionState";
import { analyzeCleanup, cancelCleanup, listDrives, optimizeDrives, runCleanup, type CategorySize, type CleanupResult, type DriveOptimization } from "../api";
import { AdminNotice, DesktopOnly, ErrorNotice, useFeatureLog } from "../shared";
import { CLEAN_CATEGORIES, CLEAN_IDS } from "../view";

const FAIL_TEXT = { "in-use": "em uso por outro programa", denied: "sem permissão", other: "erro do Windows" } as const;
const ANALYSIS_STATUS = { ok: "Lido", missing: "Não existe", denied: "Sem acesso", partial: "Parcial" } as const;
const CLEAN_STATUS = {
  ok: { label: "Limpo", kind: "ok" },
  missing: { label: "Não existe", kind: "neutral" },
  "admin-required": { label: "Exige administrador", kind: "warn" },
  "service-error": { label: "Falha no serviço", kind: "error" },
  cancelled: { label: "Cancelado", kind: "neutral" },
} as const;

/** C4 — Limpeza de sistema avançada: mede, mostra, pede confirmação e só então limpa. */
export function LimpezaPage() {
  const { runtime } = useCurrentFeature();
  const desktop = runtime === "tauri";
  const log = useFeatureLog();
  const [analysis, setAnalysis] = useSessionState<CategorySize[] | null>("desempenho:limpeza-analise", null);
  const [selected, setSelected] = useSessionState<string[]>("desempenho:limpeza-selecao", CLEAN_IDS.filter((id) => id !== "lixeira"));
  const [recycleOk, setRecycleOk] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CleanupResult | null>(null);

  const analyze = async () => {
    setAnalyzing(true);
    setError(null);
    const r = await analyzeCleanup(CLEAN_IDS);
    setAnalyzing(false);
    if (r.status !== "ok") return setError(log.failure("Análise da limpeza", r));
    setAnalysis(r.value);
    const total = r.value.reduce((s, c) => s + c.bytes, 0);
    log.info(`Análise: ${formatBytes(total)} em ${r.value.reduce((s, c) => s + c.files, 0)} arquivo(s) nas ${r.value.length} categorias (nada foi apagado).`);
  };

  // A Lixeira só entra com a autorização explícita marcada.
  const ids = CLEAN_IDS.filter((id) => selected.includes(id) && (id !== "lixeira" || recycleOk));
  const chosen = (analysis ?? []).filter((c) => ids.includes(c.id));
  const chosenBytes = chosen.reduce((s, c) => s + c.bytes, 0);
  const chosenFiles = chosen.reduce((s, c) => s + c.files, 0);

  const clean = async () => {
    setConfirm(false);
    setCleaning(true);
    setError(null);
    setResult(null);
    log.info(`Limpeza iniciada: ${ids.map((id) => CLEAN_CATEGORIES.find((c) => c.id === id)!.label).join(", ")}.`);
    const r = await runCleanup(ids);
    setCleaning(false);
    if (r.status !== "ok") return setError(log.failure("Limpeza", r));
    setResult(r.value);
    const freed = r.value.categories.reduce((s, c) => s + c.freedBytes, 0);
    const removed = r.value.categories.reduce((s, c) => s + c.removedFiles, 0);
    const failed = r.value.categories.reduce((s, c) => s + c.failedFiles, 0);
    for (const c of r.value.categories) {
      const label = CLEAN_CATEGORIES.find((x) => x.id === c.id)!.label;
      if (c.status === "ok") log.info(`${label}: ${formatBytes(c.freedBytes)} liberados, ${c.removedFiles} removido(s)${c.failedFiles ? `, ${c.failedFiles} em uso/sem acesso (mantidos)` : ""}.`);
      else log.warning(`${label}: ${CLEAN_STATUS[c.status].label}.`);
    }
    const msg = `Limpeza ${r.value.cancelled ? "cancelada" : "concluída"}: ${formatBytes(freed)} liberados, ${removed} arquivo(s) removido(s)${failed ? `, ${failed} mantido(s) por estarem em uso` : ""}.`;
    if (r.value.cancelled) log.warning(msg);
    else log.success(msg);
    void analyze();
  };

  const toggle = (id: string, on: boolean) => setSelected(on ? [...selected.filter((x) => x !== id), id] : selected.filter((x) => x !== id));

  return (
    <div className="stack">
      <DesktopOnly />
      <AdminNotice what="Sem administrador, as categorias do Windows (temporários do sistema, Windows Update, relatórios e logs) não são limpas." />

      <Panel
        title="Limpeza de Sistema"
        icon="broom"
        badge={analysis ? <Badge kind="real">{formatBytes(analysis.reduce((s, c) => s + c.bytes, 0))} encontrados</Badge> : <Badge kind="pending">Não analisado</Badge>}
        actions={
          <button type="button" className="btn btn-sm" onClick={() => void analyze()} disabled={!desktop || analyzing || cleaning}>
            <Icon name="search" size={13} />
            {analyzing ? "Analisando…" : analysis ? "Analisar de novo" : "Analisar"}
          </button>
        }
      >
        <div className="stack">
          <ErrorNotice message={error} />
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th aria-label="Selecionar" />
                  <th>Categoria</th>
                  <th>Arquivos</th>
                  <th>Tamanho</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {CLEAN_CATEGORIES.map((cat) => {
                  const a = analysis?.find((x) => x.id === cat.id);
                  const res = result?.categories.find((x) => x.id === cat.id);
                  return (
                    <tr key={cat.id}>
                      <td>
                        <input type="checkbox" className="checkbox" checked={selected.includes(cat.id)} onChange={(e) => toggle(cat.id, e.target.checked)} aria-label={`Incluir ${cat.label}`} disabled={cleaning} />
                      </td>
                      <td>
                        <div className="perf-name">
                          <span className="perf-name__main">
                            {cat.label} {cat.admin && <Badge kind="neutral">Admin</Badge>}
                          </span>
                          <span className="mono text-small text-dim">{cat.location}</span>
                          {cat.note && <span className="text-small text-dim">{cat.note}</span>}
                        </div>
                      </td>
                      <td>{a ? a.files : "—"}</td>
                      <td>{a ? formatBytes(a.bytes) : "—"}</td>
                      <td className="text-small">
                        {res ? (
                          <>
                            <Badge kind={CLEAN_STATUS[res.status].kind}>{CLEAN_STATUS[res.status].label}</Badge>
                            {res.status === "ok" && <div className="text-dim">{formatBytes(res.freedBytes)} liberados{res.failedFiles ? `, ${res.failedFiles} em uso` : ""}</div>}
                          </>
                        ) : a ? (
                          <>
                            {ANALYSIS_STATUS[a.status]}
                            {a.unreadable > 0 && <div className="text-dim">{a.unreadable} sem acesso</div>}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {selected.includes("lixeira") && (
            <label className="perf-step">
              <input type="checkbox" className="checkbox" checked={recycleOk} onChange={(e) => setRecycleOk(e.target.checked)} />
              <span className="perf-step__text">
                Autorizo esvaziar a Lixeira
                <span className="perf-step__hint">Sem esta autorização a Lixeira não é tocada, mesmo marcada acima.</span>
              </span>
            </label>
          )}

          {result && result.categories.some((c) => c.failedSamples.length > 0) && (
            <Notice variant="warn" title="Alguns arquivos ficaram (em uso ou sem permissão).">
              <p className="text-small" style={{ margin: 0 }}>
                Arquivos "em uso" pertencem a programas abertos (por exemplo, o navegador). Feche esses programas e limpe novamente para removê-los.
              </p>
              {result.categories
                .filter((c) => c.failedSamples.length > 0)
                .map((c) => (
                  <details key={c.id}>
                    <summary>
                      {CLEAN_CATEGORIES.find((x) => x.id === c.id)!.label}: {c.failedFiles} não removido(s)
                      {c.failedFiles > c.failedSamples.length ? ` (primeiros ${c.failedSamples.length})` : ""}
                    </summary>
                    <ul className="doc-list">
                      {c.failedSamples.map((f) => (
                        <li key={f.path}>
                          <span className="mono">{f.path}</span> <span className="text-dim">— {FAIL_TEXT[f.reason]}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
            </Notice>
          )}

          <div className="toolbar">
            <button type="button" className="btn btn-primary" onClick={() => setConfirm(true)} disabled={!desktop || !analysis || cleaning || analyzing || ids.length === 0}>
              <Icon name="broom" size={14} />
              {cleaning ? "Limpando…" : `Limpar ${analysis ? formatBytes(chosenBytes) : ""}`}
            </button>
            {cleaning && (
              <button type="button" className="btn" onClick={() => void cancelCleanup()}>
                <Icon name="close" size={14} />
                Cancelar
              </button>
            )}
            {!analysis && <span className="text-dim text-small">Analise primeiro para ver quantidade e tamanho.</span>}
          </div>
          <Notice variant="safe" title="O que nunca é apagado.">
            Documentos, Área de Trabalho, Downloads, Imagens, Vídeos, pastas de outros usuários, programas e pontos de restauração. Só o conteúdo das pastas acima é removido (as pastas do
            Windows ficam); arquivos em uso são pulados.
          </Notice>
        </div>
      </Panel>

      <StoragePanel desktop={desktop} />

      <ConfirmDialog
        open={confirm}
        title="Confirmar a limpeza?"
        message={`Serão removidos cerca de ${chosenFiles} arquivo(s), ${formatBytes(chosenBytes)}, de: ${ids.map((id) => CLEAN_CATEGORIES.find((c) => c.id === id)!.label).join(", ")}.${ids.includes("lixeira") ? " A Lixeira será esvaziada: esses arquivos não voltam." : ""} Arquivos em uso são mantidos.`}
        confirmLabel="Limpar"
        icon="broom"
        danger={ids.includes("lixeira")}
        onConfirm={() => void clean()}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}

const MEDIA_LABEL = { ssd: "SSD / NVMe", hdd: "HD mecânico", unknown: "Desconhecido" } as const;
const ACTION_LABEL = { trim: "TRIM (Otimizar)", defrag: "Desfragmentar", none: "Nenhuma (tipo não identificado)" } as const;

/** Armazenamento: TRIM em SSD/NVMe e desfragmentação só em HD; o backend recusa qualquer outra combinação. */
function StoragePanel({ desktop }: { desktop: boolean }) {
  const log = useFeatureLog();
  const [drives, setDrives] = useState<DriveOptimization[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<DriveOptimization | null>(null);
  const [error, setError] = useState<string | null>(null);

  const read = async () => {
    setBusy("read");
    setError(null);
    const r = await listDrives();
    setBusy(null);
    if (r.status !== "ok") return setError(log.failure("Leitura das unidades", r));
    setDrives(r.value);
  };

  const run = async (d: DriveOptimization) => {
    setConfirm(null);
    setBusy(d.drive);
    setError(null);
    log.info(`${ACTION_LABEL[d.action]} da unidade ${d.drive} iniciada.`);
    const r = await optimizeDrives([d.drive]);
    setBusy(null);
    if (r.status !== "ok") return setError(log.failure(`${ACTION_LABEL[d.action]} de ${d.drive}`, r));
    const row = r.value.find((x) => x.drive === d.drive);
    if (row?.done) log.success(`${ACTION_LABEL[d.action]} de ${d.drive} concluído.`);
    else log.warning(`${d.drive}: ${row?.error ?? "não foi concluído."}`);
    setDrives((prev) => (prev ?? []).map((x) => (x.drive === d.drive && row ? row : x)));
  };

  return (
    <Panel
      title="Otimização de armazenamento"
      icon="disk"
      actions={
        <button type="button" className="btn btn-sm" onClick={() => void read()} disabled={!desktop || busy !== null}>
          <Icon name="search" size={13} />
          {busy === "read" ? "Lendo…" : drives ? "Ler de novo" : "Ler unidades"}
        </button>
      }
    >
      <div className="stack">
        <ErrorNotice message={error} />
        {!drives ? (
          <p className="text-dim">Identifica o tipo de cada unidade. SSD/NVMe recebe TRIM; HD mecânico pode ser desfragmentado; SSD nunca é desfragmentado.</p>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Unidade</th>
                  <th>Tipo</th>
                  <th>Ação adequada</th>
                  <th>Situação</th>
                  <th aria-label="Ações" />
                </tr>
              </thead>
              <tbody>
                {drives.map((d) => (
                  <tr key={d.drive}>
                    <td>
                      {d.drive} <span className="text-dim">{d.fileSystem ?? ""}</span>
                    </td>
                    <td>{MEDIA_LABEL[d.media]}</td>
                    <td>{ACTION_LABEL[d.action]}</td>
                    <td className="text-small">{d.done === true ? <Badge kind="ok">Concluído</Badge> : d.error ? <span className="text-dim">{d.error}</span> : "—"}</td>
                    <td>
                      {d.action !== "none" && (
                        <button type="button" className="btn btn-sm" onClick={() => setConfirm(d)} disabled={busy !== null}>
                          {busy === d.drive ? "Executando…" : d.action === "trim" ? "Executar TRIM" : "Desfragmentar"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirm !== null}
        title={confirm ? `${ACTION_LABEL[confirm.action]} em ${confirm.drive}?` : ""}
        message={
          confirm?.action === "defrag"
            ? `A desfragmentação de ${confirm.drive} (HD mecânico) pode levar de minutos a horas e deixa o disco lento enquanto roda. Exige administrador.`
            : `O TRIM de ${confirm?.drive ?? ""} (SSD) é rápido e seguro. Exige administrador.`
        }
        confirmLabel="Executar"
        icon="disk"
        onConfirm={() => confirm && void run(confirm)}
        onCancel={() => setConfirm(null)}
      />
    </Panel>
  );
}
