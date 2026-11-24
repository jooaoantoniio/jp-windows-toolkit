import { useState } from "react";
import { Icon } from "../../../core/components/common/Icon";
import { ConfirmDialog } from "../../../core/components/common/ConfirmDialog";
import { Badge } from "../../../core/components/feature/Badge";
import { EmptyState } from "../../../core/components/feature/EmptyState";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { RulesPanels } from "../../../core/components/feature/RulesPanels";
import {
  analyzeCleanup,
  cancelCleanup,
  listOptimization,
  runCleanup,
  runCleanupScript,
  runOptimization,
  type ApiResult,
  type CategoryResult,
  type CategorySize,
  type CleanupAnalysisResult,
  type CleanupResult,
  type DriveOptimization,
} from "../cleanup/api";
import { CLEANUP_CATEGORIES, PROTECTED_LOCATIONS } from "../data/cleanupPlan";
import { MAINTENANCE_TOOL_SPECS } from "../../../core/catalog/maintenanceActions";
import { formatBytes } from "../../../core/lib/format";
import { useSessionState } from "../../../core/lib/sessionState";
import { useLog } from "../../../core/logging/LogProvider";
import "../../../core/styles/pages/sistema.css";
import "../../../core/styles/pages/manutencao.css";

const IDS = CLEANUP_CATEGORIES.map((c) => c.id);
const LABEL = new Map(CLEANUP_CATEGORIES.map((c) => [c.id, c.label]));

const MEDIA_LABEL = { ssd: "SSD", hdd: "HD", unknown: "Não identificado" } as const;
const ACTION_LABEL = { trim: "TRIM (otimização do SSD)", defrag: "Desfragmentação", none: "Nenhuma" } as const;

/** Observação sobre o resultado da medição de uma categoria. */
function sizeNote(m: CategorySize): string {
  if (m.status === "missing") return "Pasta não encontrada neste computador.";
  if (m.status === "denied") return "Sem permissão para ler esta pasta: abra o app como administrador para medir.";
  const parts = [`${m.files.toLocaleString("pt-BR")} arquivo(s)`];
  if (m.status === "partial") parts.push("medição parcial (muitos itens): o total real é maior");
  if (m.unreadable > 0) parts.push(`${m.unreadable.toLocaleString("pt-BR")} item(ns) em uso ou sem permissão ficaram de fora`);
  return parts.join(" · ");
}

const CLEAN_STATUS_TEXT: Record<CategoryResult["status"], string> = {
  ok: "Concluído",
  missing: "Pasta não encontrada",
  "admin-required": "Exige administrador",
  "service-error": "Não foi possível parar o serviço do Windows Update",
  cancelled: "Cancelado",
};

const FAIL_TEXT = { "in-use": "em uso por outro programa", denied: "sem permissão", other: "erro do Windows" } as const;

function errorTitle(code: string, fallback: string): string {
  return code === "ELEVATION_REQUIRED" ? "Abra o app como administrador." : fallback;
}

export function LimpezaTurboPage() {
  const logger = useLog();
  const { feature } = useCurrentFeature();
  const spec = MAINTENANCE_TOOL_SPECS[feature.id];
  const prefix = `[${feature.code}]`;

  const [selected, setSelected] = useSessionState<string[]>("c1.selected", IDS);
  const [analysisResult, setAnalysisResult] = useSessionState<CleanupAnalysisResult | { status: "never" }>("c1.analysis", { status: "never" });
  const [cleanResult, setCleanResult] = useSessionState<ApiResult<CleanupResult> | { status: "never" }>("c1.clean", { status: "never" });
  const [drivesResult, setDrivesResult] = useSessionState<ApiResult<DriveOptimization[]> | { status: "never" }>("c1.drives", { status: "never" });
  const [optResult, setOptResult] = useSessionState<ApiResult<DriveOptimization[]> | { status: "never" }>("c1.optimized", { status: "never" });
  const [drivePick, setDrivePick] = useSessionState<string[]>("c1.drive-pick", []);
  const [busy, setBusy] = useState<null | "analyze" | "clean" | "drives" | "optimize" | "script">(null);
  const [confirm, setConfirm] = useState<null | "clean" | "optimize" | "script">(null);
  const [scriptResult, setScriptResult] = useSessionState<ApiResult<null> | { status: "never" }>("c1.script", { status: "never" });

  const analysis = analysisResult.status === "ok" ? analysisResult.analysis : null;
  const measured = new Map((analysis?.categories ?? []).map((c) => [c.id, c]));
  const selectedBytes = (analysis?.categories ?? []).filter((c) => selected.includes(c.id) && c.status !== "denied").reduce((sum, c) => sum + c.bytes, 0);
  const drives = drivesResult.status === "ok" ? drivesResult.value : null;
  const toggle = (id: string) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const toggleDrive = (d: string) => setDrivePick(drivePick.includes(d) ? drivePick.filter((x) => x !== d) : [...drivePick, d]);

  const analyze = async () => {
    setBusy("analyze");
    try {
      setAnalysisResult(await analyzeCleanup(IDS));
    } finally {
      setBusy(null);
    }
  };

  const clean = async () => {
    setConfirm(null);
    setBusy("clean");
    logger.info(`${prefix} Limpeza iniciada (${selected.length} categoria(s)).`, { operation: feature.id });
    try {
      const r = await runCleanup(selected, IDS);
      setCleanResult(r);
      if (r.status === "error") logger.error(`${prefix} Falha na limpeza: ${r.message}`, { operation: feature.id });
      else if (r.status === "ok") {
        const freed = r.value.categories.reduce((s, c) => s + c.freedBytes, 0);
        logger.success(`${prefix} Limpeza ${r.value.cancelled ? "cancelada" : "concluída"}: ${formatBytes(freed)} liberados.`, { operation: feature.id });
      } else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
      setAnalysisResult(await analyzeCleanup(IDS));
    } finally {
      setBusy(null);
    }
  };

  const runScript = async () => {
    setConfirm(null);
    setBusy("script");
    logger.info(`${prefix} Script de limpeza iniciado.`, { operation: feature.id });
    try {
      const r = await runCleanupScript();
      setScriptResult(r);
      if (r.status === "error") logger.error(`${prefix} Falha no script de limpeza: ${r.message}`, { operation: feature.id });
      else if (r.status === "ok") logger.success(`${prefix} Script de limpeza finalizado.`, { operation: feature.id });
      else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
      setAnalysisResult({ status: "never" });
    } finally {
      setBusy(null);
    }
  };

  const loadDrives = async () => {
    setBusy("drives");
    try {
      const r = await listOptimization();
      setDrivesResult(r);
      setOptResult({ status: "never" });
      if (r.status === "ok") setDrivePick(r.value.filter((d) => d.action !== "none").map((d) => d.drive));
      else if (r.status === "error") logger.error(`${prefix} Falha ao identificar as unidades: ${r.message}`, { operation: feature.id });
    } finally {
      setBusy(null);
    }
  };

  const optimize = async () => {
    setConfirm(null);
    setBusy("optimize");
    logger.info(`${prefix} Otimização iniciada: ${drivePick.join(", ")}.`, { operation: feature.id });
    try {
      const r = await runOptimization(drivePick);
      setOptResult(r);
      if (r.status === "error") logger.error(`${prefix} Falha na otimização: ${r.message}`, { operation: feature.id });
      else if (r.status === "unavailable") logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
    } finally {
      setBusy(null);
    }
  };

  const cleanDone = cleanResult.status === "ok" ? cleanResult.value : null;
  const optRows = optResult.status === "ok" ? optResult.value : null;
  const pickedRows = (drives ?? []).filter((d) => drivePick.includes(d.drive));
  const working = busy === "clean" || busy === "optimize" || busy === "script";

  return (
    <div className="stack">
      <Panel
        title="Limpeza de arquivos (script)"
        icon="broom"
        badge={busy === "script" ? <Badge kind="pending">Executando…</Badge> : scriptResult.status === "ok" ? <Badge kind="ok">Concluído</Badge> : <Badge kind="warn">Admin recomendado</Badge>}
        actions={
          <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirm("script")} disabled={busy !== null} aria-busy={busy === "script"}>
            <Icon name="broom" size={13} />
            {busy === "script" ? "Executando…" : "Executar limpeza"}
          </button>
        }
      >
        <div className="stack">
          <p className="text-dim text-small" style={{ margin: 0 }}>
            Executa o script de limpeza de temporários (V4.1) em uma janela de console: Lixeira, Temp e logs do Windows, Prefetch, caches de
            navegadores (Edge, Chrome, Firefox, Vivaldi, Brave), Adobe, Spotify, OneDrive e TeamViewer, em todos os perfis de usuário.
          </p>
          <Notice variant="warn" title="O script também faz estas alterações:">
            <ul className="doc-list">
              <li>Fecha Edge, Chrome, Firefox, Vivaldi, Brave e OneDrive (salve o que estiver aberto).</li>
              <li>Desativa a hibernação (remove o hiberfil.sys).</li>
              <li>Reinicia o Explorer (a tela pode piscar).</li>
              <li>Esvazia a Lixeira e apaga o Prefetch.</li>
            </ul>
          </Notice>
          {busy === "script" && (
            <Notice variant="info" title="Executando o script…">
              Acompanhe na janela de console que foi aberta. Ao final, pressione uma tecla nela para fechar.
            </Notice>
          )}
          {scriptResult.status === "error" && (
            <Notice variant="warn" title={errorTitle(scriptResult.code, "Não foi possível executar o script.")}>
              {scriptResult.message}
            </Notice>
          )}
          {scriptResult.status === "unavailable" && (
            <Notice variant="info" title="Disponível apenas no aplicativo desktop.">
              {scriptResult.message}
            </Notice>
          )}
          {scriptResult.status === "ok" && (
            <Notice variant="safe" title="Script de limpeza finalizado.">
              Confira o resultado na janela de console do script.
            </Notice>
          )}
        </div>
      </Panel>

      <Panel
        title="Limpeza por categoria"
        icon="broom"
        badge={analysis ? <Badge kind="real">Medido: {formatBytes(selectedBytes)}</Badge> : <Badge kind="pending">{busy === "analyze" ? "Medindo…" : "Tamanho não calculado"}</Badge>}
        actions={
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void analyze()} disabled={busy !== null} aria-busy={busy === "analyze"}>
              <Icon name="refresh" size={13} />
              {busy === "analyze" ? "Medindo…" : analysis ? "Medir novamente" : "Medir tamanhos"}
            </button>
            {busy === "clean" ? (
              <button type="button" className="btn btn-sm" onClick={() => void cancelCleanup()}>
                <Icon name="xCircle" size={13} />
                Cancelar limpeza
              </button>
            ) : (
              <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirm("clean")} disabled={busy !== null || selected.length === 0}>
                <Icon name="broom" size={13} />
                Limpar selecionados
              </button>
            )}
          </>
        }
      >
        <div className="stack">
          {analysisResult.status === "error" && (
            <Notice variant="warn" title="Não foi possível medir os tamanhos.">
              {analysisResult.message}
            </Notice>
          )}
          {analysisResult.status === "unavailable" && (
            <Notice variant="info" title="Disponível apenas no aplicativo desktop.">
              {analysisResult.message}
            </Notice>
          )}
          <ul className="cleanup-list">
            {CLEANUP_CATEGORIES.map((c) => {
              const m = measured.get(c.id);
              return (
                <li key={c.id}>
                  <label className="cleanup-item">
                    <input type="checkbox" className="checkbox" checked={selected.includes(c.id)} onChange={() => toggle(c.id)} disabled={working} />
                    <span className="cleanup-item__text">
                      <span className="cleanup-item__label">
                        {c.label} {c.requiresAdmin && <Badge kind="warn">Admin</Badge>}
                      </span>
                      <span className="cleanup-item__path mono">{c.location}</span>
                      {c.note && <span className="cleanup-item__note">{c.note}</span>}
                      {m && <span className="cleanup-item__note">{sizeNote(m)}</span>}
                    </span>
                    <span className="cleanup-item__size">{m && m.status !== "missing" && m.status !== "denied" ? formatBytes(m.bytes) : "—"}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          {busy === "clean" && (
            <Notice variant="info" title="Limpando…">
              Pode levar alguns minutos. Use "Cancelar limpeza" para parar entre um arquivo e outro.
            </Notice>
          )}
          {cleanResult.status === "error" && (
            <Notice variant="warn" title={errorTitle(cleanResult.code, "Não foi possível limpar.")}>
              {cleanResult.message}
            </Notice>
          )}
          {cleanDone && (
            <Notice variant={cleanDone.cancelled ? "warn" : "safe"} title={`${cleanDone.cancelled ? "Limpeza cancelada" : "Limpeza concluída"}: ${formatBytes(cleanDone.categories.reduce((s, c) => s + c.freedBytes, 0))} liberados.`}>
              <ul className="doc-list">
                {cleanDone.categories.map((c) => (
                  <li key={c.id}>
                    <Icon name={c.status === "ok" && c.failedFiles === 0 ? "check" : "alert"} size={14} />
                    <strong>{LABEL.get(c.id)}</strong>: {CLEAN_STATUS_TEXT[c.status]}
                    {c.status === "ok" || c.status === "cancelled"
                      ? ` · ${formatBytes(c.freedBytes)} (${c.removedFiles.toLocaleString("pt-BR")} arquivo(s))${c.failedFiles ? ` · ${c.failedFiles.toLocaleString("pt-BR")} em uso ou sem permissão não foram removidos` : ""}`
                      : ""}
                    {c.failedSamples.length > 0 && (
                      <details>
                        <summary>Ver os arquivos não removidos{c.failedFiles > c.failedSamples.length ? ` (primeiros ${c.failedSamples.length} de ${c.failedFiles.toLocaleString("pt-BR")})` : ""}</summary>
                        <ul className="doc-list">
                          {c.failedSamples.map((f) => (
                            <li key={f.path}>
                              <span className="mono">{f.path}</span> <span className="text-dim">— {FAIL_TEXT[f.reason]}</span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
              {cleanDone.categories.some((c) => c.failedFiles > 0) && (
                <p className="text-small" style={{ margin: "var(--space-2, 8px) 0 0" }}>
                  Arquivos "em uso" pertencem a programas abertos (por exemplo, o Word ou o navegador). Feche esses programas e limpe novamente para removê-los.
                </p>
              )}
            </Notice>
          )}
        </div>
      </Panel>

      <Panel
        title="Otimização das unidades"
        icon="disk"
        badge={optRows ? <Badge kind="real">Concluída</Badge> : drives ? <Badge kind="real">{drives.length} unidade(s)</Badge> : <Badge kind="pending">{busy === "drives" ? "Lendo…" : "Não identificadas"}</Badge>}
        actions={
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void loadDrives()} disabled={busy !== null} aria-busy={busy === "drives"}>
              <Icon name="refresh" size={13} />
              {busy === "drives" ? "Lendo…" : drives ? "Identificar novamente" : "Identificar unidades"}
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setConfirm("optimize")} disabled={busy !== null || drivePick.length === 0}>
              <Icon name="rocket" size={13} />
              {busy === "optimize" ? "Otimizando…" : "Otimizar selecionadas"}
            </button>
          </>
        }
      >
        <div className="stack">
          <p className="text-dim text-small" style={{ margin: 0 }}>
            SSD recebe só TRIM; HD recebe desfragmentação. Unidades de tipo não identificado não são otimizadas.
          </p>
          {drivesResult.status === "error" && (
            <Notice variant="warn" title="Não foi possível identificar as unidades.">
              {drivesResult.message}
            </Notice>
          )}
          {drivesResult.status === "unavailable" && (
            <Notice variant="info" title="Disponível apenas no aplicativo desktop.">
              {drivesResult.message}
            </Notice>
          )}
          {optResult.status === "error" && (
            <Notice variant="warn" title={errorTitle(optResult.code, "Não foi possível otimizar.")}>
              {optResult.message}
            </Notice>
          )}
          {busy === "optimize" && (
            <Notice variant="info" title="Otimizando…">
              A desfragmentação de um HD pode levar bastante tempo. Não feche o app até terminar.
            </Notice>
          )}
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th />
                  <th>Unidade</th>
                  <th>Tipo</th>
                  <th>Ação prevista</th>
                  <th>Resultado</th>
                </tr>
              </thead>
              <tbody>
                {!drives || drives.length === 0 ? (
                  <tr className="data-table__empty">
                    <td colSpan={5}>
                      <EmptyState icon="disk" title={drives ? "Nenhuma unidade encontrada" : "Unidades não identificadas"}>
                        {drives ? "O Windows não listou unidades fixas." : 'Clique em "Identificar unidades" para ler o tipo de cada uma.'}
                      </EmptyState>
                    </td>
                  </tr>
                ) : (
                  drives.map((d) => {
                    const done = optRows?.find((r) => r.drive === d.drive);
                    return (
                      <tr key={d.drive}>
                        <td>
                          <input type="checkbox" className="checkbox" checked={drivePick.includes(d.drive)} onChange={() => toggleDrive(d.drive)} disabled={d.action === "none" || busy !== null} aria-label={`Otimizar ${d.drive}`} />
                        </td>
                        <td>
                          <strong>{d.drive}</strong> <span className="text-dim text-small">{d.fileSystem ?? ""}</span>
                        </td>
                        <td>{MEDIA_LABEL[d.media]}</td>
                        <td>
                          <Badge kind={d.action === "none" ? "warn" : "ok"}>{ACTION_LABEL[d.action]}</Badge>
                        </td>
                        <td>
                          {done?.done === true && <Badge kind="ok">Concluído</Badge>}
                          {done?.done === false && <Badge kind="error">Falhou</Badge>}
                          {done?.done === false && done.error && <div className="text-dim text-small">{done.error}</div>}
                          {!done && <span className="text-dim">—</span>}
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

      <RulesPanels rules={spec.safetyRules} never={spec.neverDoes} />

      <Notice variant="warn" title="Esta ferramenta apaga arquivos temporários e otimiza unidades.">
        Só as categorias listadas abaixo são limpas, e apenas o conteúdo delas. Documentos, Downloads, Área de Trabalho, Lixeira e
        pastas de outros usuários nunca são tocados. Arquivos em uso são ignorados. Toda ação pede confirmação, e as de sistema
        exigem o app aberto como administrador.
      </Notice>

      <div className="grid-2">
        <Panel title="Pré-requisitos" icon="checkCircle" collapsible>
          <ul className="doc-list">
            {spec.prerequisites.map((p) => (
              <li key={p}>
                <Icon name="check" size={14} />
                {p}
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Nunca incluídos" icon="lock" collapsible>
          <ul className="doc-list">
            {PROTECTED_LOCATIONS.map((p) => (
              <li key={p}>
                <Icon name="shield" size={14} />
                {p}
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <ConfirmDialog
        open={confirm === "clean"}
        danger
        icon="broom"
        title="Limpar os itens selecionados?"
        message={`Serão removidos os arquivos de: ${selected.map((id) => LABEL.get(id)).join("; ")}.${analysis ? ` Tamanho medido: ${formatBytes(selectedBytes)}.` : ""} Arquivos pessoais não são tocados e arquivos em uso são ignorados. Esta ação não pode ser desfeita.`}
        confirmLabel="Limpar"
        onConfirm={() => void clean()}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "script"}
        danger
        icon="broom"
        title="Executar o script de limpeza?"
        message="O script apaga temporários, caches e logs de TODOS os perfis de usuário, esvazia a Lixeira, apaga o Prefetch, fecha navegadores e o OneDrive, desativa a hibernação e reinicia o Explorer. Salve seu trabalho antes. Esta ação não pode ser desfeita."
        confirmLabel="Executar"
        onConfirm={() => void runScript()}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "optimize"}
        icon="disk"
        title="Otimizar as unidades selecionadas?"
        message={`${pickedRows.map((d) => `${d.drive} (${MEDIA_LABEL[d.media]}): ${ACTION_LABEL[d.action]}`).join("; ")}. Feche os programas abertos; a desfragmentação de um HD pode demorar.`}
        confirmLabel="Otimizar"
        onConfirm={() => void optimize()}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
