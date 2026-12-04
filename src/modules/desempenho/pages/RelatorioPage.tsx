import { useState } from "react";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { DestinationField } from "../../../core/components/feature/DestinationField";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { readSessionState, writeSessionState } from "../../../core/lib/sessionState";
import { useDestinationFolder } from "../../../core/lib/useDestinationFolder";
import { listStartup, openReport, readHistory, runDiagnosis, saveReport, type Diagnosis, type OptimizeResult, type QualityReport, type SavedReport, type StartupEntry } from "../api";
import { DesktopOnly, ErrorNotice, useFeatureLog } from "../shared";
import { buildHtmlReport, buildTextReport, dateText } from "../view";
import { DIAG_KEY } from "./DiagnosticoPage";
import { STARTUP_KEY } from "./InicializacaoPage";
import { LAST_OPTIMIZE_KEY } from "./OptimizeRunner";
import { NET_KEY } from "./RedePage";

/** F8 — Relatório de desempenho em TXT e HTML, com o diagnóstico, a inicialização, a última otimização e o histórico. */
export function RelatorioPage() {
  const { runtime } = useCurrentFeature();
  const desktop = runtime === "tauri";
  const log = useFeatureLog();
  const dest = useDestinationFolder("desempenho:relatorio-destino", desktop, log.prefix);
  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedReport | null>(null);
  const diag = readSessionState<Diagnosis | null>(DIAG_KEY, null);

  const generate = async () => {
    setError(null);
    setSaved(null);
    try {
      let d = diag;
      if (!d) {
        setStage("Executando o diagnóstico…");
        const r = await runDiagnosis();
        if (r.status !== "ok") return setError(log.failure("Diagnóstico para o relatório", r));
        d = r.value;
        writeSessionState(DIAG_KEY, d);
      }
      let startup = readSessionState<StartupEntry[] | null>(STARTUP_KEY, null);
      if (!startup) {
        setStage("Lendo a inicialização…");
        const r = await listStartup();
        startup = r.status === "ok" ? r.value : null;
        if (startup) writeSessionState(STARTUP_KEY, startup);
      }
      setStage("Lendo o histórico…");
      const h = await readHistory();
      const input = {
        diagnosis: d,
        startup,
        history: h.status === "ok" ? h.value : null,
        optimization: readSessionState<OptimizeResult | null>(LAST_OPTIMIZE_KEY, null),
        network: readSessionState<QualityReport | null>(NET_KEY, null),
        generatedAt: new Date(),
      };
      setStage("Gravando…");
      const r = await saveReport(dest.value.trim(), d.computer, buildTextReport(input), buildHtmlReport(input));
      if (r.status !== "ok") return setError(log.failure("Salvar relatório", r));
      setSaved(r.value);
      log.success(`Relatório salvo: ${r.value.txtPath} e ${r.value.htmlPath}`);
    } finally {
      setStage(null);
    }
  };

  const open = async (path: string) => {
    const r = await openReport(path);
    if (r.status !== "ok") setError(log.failure("Abrir relatório", r));
  };

  return (
    <div className="stack">
      <DesktopOnly />
      <Panel title="Relatório de Desempenho" icon="report" badge={diag ? <Badge kind="real">Diagnóstico de {dateText(new Date(diag.readAtMs))}</Badge> : <Badge kind="pending">Sem diagnóstico</Badge>}>
        <div className="stack">
          <p className="text-dim">
            Gera dois arquivos (TXT e HTML) com a classificação, problemas e recomendações, hardware, discos, segurança, processos, serviços, programas de inicialização, a última
            otimização e o teste de rede desta sessão, e o histórico de alterações. {diag ? "Usa o diagnóstico já feito (F1)." : "Como ainda não há diagnóstico, ele é executado antes (somente leitura)."}
          </p>
          <DestinationField value={dest.value} onChange={dest.setValue} onPick={() => void dest.pick()} picking={dest.picking} />
          {dest.checkError && <ErrorNotice message={dest.checkError} title="Pasta de destino" />}
          <div className="toolbar">
            <button type="button" className="btn btn-primary" onClick={() => void generate()} disabled={!desktop || stage !== null || !dest.valid}>
              <Icon name="report" size={14} />
              {stage ?? "Gerar relatório"}
            </button>
            {!dest.valid && <span className="text-small text-dim">Escolha uma pasta de destino válida.</span>}
          </div>
          <ErrorNotice message={error} />
          {saved && (
            <Notice variant="safe" title="Relatório salvo.">
              <div className="stack">
                <span className="mono text-small">{saved.txtPath}</span>
                <span className="mono text-small">{saved.htmlPath}</span>
                <div className="toolbar">
                  <button type="button" className="btn btn-sm" onClick={() => void open(saved.htmlPath)}>
                    <Icon name="external" size={13} />
                    Abrir HTML
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => void open(saved.txtPath)}>
                    <Icon name="file" size={13} />
                    Abrir TXT
                  </button>
                </div>
              </div>
            </Notice>
          )}
        </div>
      </Panel>
    </div>
  );
}
