import { useState } from "react";
import { ConfirmDialog } from "../../../core/components/common/ConfirmDialog";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { useLog } from "../../../core/logging/LogProvider";
import { runQuickAction } from "../printers/api";
import { detectProblems, networkAdvice, registryAdvice } from "../printers/view";
import { ActivityLog, AdminNotice, OPERATION, usePrinters, useStepLogger } from "./shared";
import "./impressoras.css";

type StepState = "pending" | "running" | "done" | "failed" | "skipped";

const STEPS = [
  "Verificar e iniciar o Spooler e os serviços dependentes",
  "Parar o Spooler, limpar a pasta PRINTERS e iniciar de novo",
  "Tirar todas as impressoras do modo offline",
  "Testar a rede de cada impressora com IP",
  "Imprimir uma página de teste na impressora selecionada",
] as const;

interface Summary {
  wrong: string[];
  fixed: string[];
  manual: string[];
}

const BADGE: Record<StepState, { kind: "pending" | "neutral" | "ok" | "error"; label: string }> = {
  pending: { kind: "pending", label: "Aguardando" },
  running: { kind: "neutral", label: "Executando…" },
  done: { kind: "ok", label: "Concluído" },
  failed: { kind: "error", label: "Falhou" },
  skipped: { kind: "pending", label: "Pulado" },
};

export function CorrecaoAutomaticaPage() {
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const logger = useLog();
  const desktop = runtime === "tauri";
  const { report, scan, testNetwork, selected } = usePrinters(prefix);
  const logSteps = useStepLogger(prefix);
  const [states, setStates] = useState<StepState[]>(STEPS.map(() => "pending"));
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [askTestPage, setAskTestPage] = useState<((yes: boolean) => void) | null>(null);

  const set = (i: number, s: StepState) => setStates((prev) => prev.map((v, k) => (k === i ? s : v)));

  const ask = () => new Promise<boolean>((resolve) => setAskTestPage(() => (yes: boolean) => { setAskTestPage(null); resolve(yes); }));

  const runAll = async () => {
    setRunning(true);
    setSummary(null);
    setStates(STEPS.map(() => "pending"));
    logger.info(`${prefix} Correção automática iniciada.`, { operation: OPERATION });
    const before = (await scan()) ?? report;
    const wrong = before ? detectProblems(before) : [];
    const fixed: string[] = [];
    const manual: string[] = [];

    // 1. Spooler e dependentes
    set(0, "running");
    const r1 = logSteps("Verificar o Spooler", await runQuickAction("ensure-spooler"));
    set(0, r1?.ok ? "done" : "failed");
    if (r1?.ok) r1.steps.filter((s) => s.level === "warning").forEach((s) => fixed.push(s.message));
    else manual.push("O Spooler não pôde ser verificado ou iniciado: abra os Serviços (services.msc) e confira o \"Spooler de Impressão\".");

    // 2. Limpar a fila
    set(1, "running");
    const r2 = logSteps("Limpar fila travada", await runQuickAction("clear-queue"));
    set(1, r2?.ok ? "done" : "failed");
    if (r2?.ok) fixed.push(r2.data.removed ? `${r2.data.removed} arquivo(s) de trabalhos presos removidos da fila.` : "Fila conferida: não havia trabalhos presos.");
    else manual.push("A fila não pôde ser limpa: tente de novo com o app como administrador.");

    // 3. Todas fora do modo offline
    set(2, "running");
    const r3 = logSteps("Tirar do modo offline", await runQuickAction("set-online"));
    set(2, r3?.ok ? "done" : "failed");
    if (r3?.ok && r3.data.count) fixed.push(`${r3.data.count} impressora(s) saíram do modo offline.`);
    if (!r3?.ok) manual.push("Não foi possível tirar as impressoras do modo offline.");

    // 4. Rede
    set(3, "running");
    const after = (await scan()) ?? before;
    const nets = after ? await testNetwork(after) : [];
    set(3, "done");
    if (after) {
      manual.push(...networkAdvice(after, nets));
      // Correções de registro: só sugeridas, nunca aplicadas sozinhas.
      manual.push(...registryAdvice(after));
    }

    // 5. Página de teste (pergunta antes)
    if (selected) {
      const yes = await ask();
      if (yes) {
        set(4, "running");
        const r5 = logSteps("Imprimir página de teste", await runQuickAction("test-page", selected));
        set(4, r5?.ok ? "done" : "failed");
        if (r5?.ok) fixed.push(`Página de teste enviada para "${selected}". Confira se saiu na impressora.`);
        else manual.push(`A página de teste não foi enviada para "${selected}".`);
      } else set(4, "skipped");
    } else {
      set(4, "skipped");
      logger.info(`${prefix} Página de teste pulada: nenhuma impressora selecionada no Diagnóstico.`, { operation: OPERATION });
    }

    setSummary({ wrong, fixed, manual });
    logger.success(`${prefix} Correção automática terminada: ${fixed.length} correção(ões), ${manual.length} ponto(s) para ação manual.`, { operation: OPERATION });
    setRunning(false);
  };

  const blocked = !desktop ? "Disponível apenas no aplicativo desktop." : report && !report.elevated ? "Precisa do app aberto como administrador." : undefined;

  return (
    <div className="stack">
      <AdminNotice report={report} />
      <Notice variant="info" title="O que a correção automática faz">
        Executa em sequência as correções seguras: Spooler, limpeza da fila, modo offline e teste de rede. As correções de
        registro (erros 0x11b, 0x709 e 0xbcb) nunca são aplicadas sozinhas: quando fizer sentido, elas aparecem como sugestão no resumo.
      </Notice>

      <Panel
        title="Correção automática"
        icon="rocket"
        actions={
          <button type="button" className="btn btn-primary" onClick={() => void runAll()} disabled={running || blocked !== undefined} title={blocked}>
            <Icon name="rocket" size={14} />
            {running ? "Corrigindo…" : "Iniciar correção automática"}
          </button>
        }
      >
        <ol className="auto-steps">
          {STEPS.map((label, i) => (
            <li key={label} className={`auto-step is-${states[i]}`}>
              <span className="auto-step__num mono">{i + 1}</span>
              <span className="auto-step__label">
                {label}
                {i === 4 && <span className="text-dim text-small"> {selected ? `("${selected}", com confirmação)` : "(selecione a impressora no Diagnóstico)"}</span>}
              </span>
              <Badge kind={BADGE[states[i]].kind}>{BADGE[states[i]].label}</Badge>
            </li>
          ))}
        </ol>
      </Panel>

      {summary && (
        <Panel title="Resumo" icon="report">
          <div className="auto-summary">
            <section>
              <h3>O que estava errado</h3>
              {summary.wrong.length ? <ul>{summary.wrong.map((t) => <li key={t}>{t}</li>)}</ul> : <p className="text-dim">Nenhum problema detectado na varredura inicial.</p>}
            </section>
            <section>
              <h3>O que foi corrigido</h3>
              {summary.fixed.length ? <ul>{summary.fixed.map((t) => <li key={t}>{t}</li>)}</ul> : <p className="text-dim">Nada precisou ser corrigido.</p>}
            </section>
            <section>
              <h3>Precisa de ação manual</h3>
              {summary.manual.length ? <ul>{summary.manual.map((t) => <li key={t}>{t}</li>)}</ul> : <p className="text-dim">Nenhuma ação manual pendente.</p>}
            </section>
          </div>
        </Panel>
      )}

      <ActivityLog />

      <ConfirmDialog
        open={askTestPage !== null}
        icon="file"
        title="Imprimir página de teste?"
        message={`Enviar uma página de teste para "${selected ?? ""}"? Ela gasta uma folha.`}
        confirmLabel="Imprimir"
        onConfirm={() => askTestPage?.(true)}
        onCancel={() => askTestPage?.(false)}
      />
    </div>
  );
}
