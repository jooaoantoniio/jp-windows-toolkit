import { useCallback, useState } from "react";
import { Badge } from "../../../core/components/feature/Badge";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { useSessionState } from "../../../core/lib/sessionState";
import { useLog, useLogEntries } from "../../../core/logging/LogProvider";
import { netTest, scanPrinters, type NetTest, type Result, type ScanReport, type Step } from "../printers/api";
import { printerIps } from "../printers/view";

/** Id de operação comum: o registro de atividades da aba mostra só estes eventos. */
export const OPERATION = "impressoras";

export type ScanState = { status: "never" } | { status: "loading" } | { status: "ok"; scan: ScanReport } | { status: "error"; message: string };

/** Estado compartilhado pelas telas da aba: última varredura, testes de rede e impressora selecionada. */
export function usePrinters(prefix: string) {
  const logger = useLog();
  const [scanState, setScanState] = useSessionState<ScanState>("e.scan", { status: "never" });
  const [nets, setNets] = useSessionState<NetTest[]>("e.nets", []);
  const [selected, setSelected] = useSessionState<string | null>("e.selected", null);
  const [testing, setTesting] = useState(false);

  const scan = useCallback(async (): Promise<ScanReport | null> => {
    setScanState({ status: "loading" });
    logger.info(`${prefix} Escaneando impressoras e serviços...`, { operation: OPERATION });
    const r = await scanPrinters();
    if (r.status !== "ok") {
      setScanState({ status: "error", message: r.message });
      if (r.status === "error") logger.error(`${prefix} Falha ao escanear: ${r.message}`, { operation: OPERATION });
      else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel", operation: OPERATION });
      return null;
    }
    const s = r.value;
    setScanState({ status: "ok", scan: s });
    // A seleção só continua valendo se a impressora ainda existe.
    if (selected && !s.printers.some((p) => p.name === selected)) setSelected(null);
    logger.success(`${prefix} ${s.printers.length} impressora(s) encontrada(s); ${s.services.filter((x) => x.status === "Running").length} de ${s.services.length} serviço(s) em execução.`, { operation: OPERATION });
    return s;
  }, [logger, prefix, selected, setScanState, setSelected]);

  const testNetwork = useCallback(
    async (target: ScanReport): Promise<NetTest[]> => {
      const ips = printerIps(target);
      if (ips.length === 0) {
        setNets([]);
        logger.info(`${prefix} Nenhuma impressora com IP para testar na rede.`, { operation: OPERATION });
        return [];
      }
      setTesting(true);
      logger.info(`${prefix} Testando a rede de ${ips.length} IP(s): ping e portas 9100, 515 e 631...`, { operation: OPERATION });
      const r = await netTest(ips);
      setTesting(false);
      if (r.status !== "ok") {
        logger.error(`${prefix} Teste de rede: ${r.message}`, { operation: OPERATION });
        return [];
      }
      setNets(r.value);
      for (const n of r.value) {
        const open = n.ports.filter((p) => p.open).map((p) => p.port);
        const line = `${n.ip}: ping ${n.ping ? `ok (${n.latencyMs ?? "?"} ms)` : "sem resposta"}; portas abertas: ${open.length ? open.join(", ") : "nenhuma"}.`;
        if (!n.ping && open.length === 0) logger.error(`${prefix} ${line}`, { operation: OPERATION });
        else if (open.length === 0) logger.warning(`${prefix} ${line}`, { operation: OPERATION });
        else logger.success(`${prefix} ${line}`, { operation: OPERATION });
      }
      return r.value;
    },
    [logger, prefix, setNets],
  );

  const report = scanState.status === "ok" ? scanState.scan : null;
  return { scanState, report, scan, nets, testNetwork, testing, selected, setSelected };
}

/** Grava no registro cada passo devolvido pelo backend, com o prefixo da tela. */
export function useStepLogger(prefix: string) {
  const logger = useLog();
  return useCallback(
    <T extends { ok: boolean; steps: Step[] }>(title: string, r: Result<T>): T | null => {
      logger.info(`${prefix} ${title}: iniciado.`, { operation: OPERATION });
      if (r.status === "unavailable") {
        logger.warning(`${prefix} ${title}: ${r.message}`, { tag: "indisponivel", operation: OPERATION });
        return null;
      }
      if (r.status === "error") {
        logger.error(`${prefix} ${title}: falhou (${r.code}) – ${r.message}`, { operation: OPERATION });
        return null;
      }
      for (const s of r.value.steps) logger.log({ level: s.level, message: `${prefix} ${s.message}`, operation: OPERATION });
      if (r.value.ok) logger.success(`${prefix} ${title}: concluído.`, { operation: OPERATION });
      else logger.error(`${prefix} ${title}: não foi concluído.`, { operation: OPERATION });
      return r.value;
    },
    [logger, prefix],
  );
}

/** Aviso quando o app não está como administrador: as correções ficam desativadas. */
export function AdminNotice({ report }: { report: ScanReport | null }) {
  if (!report || report.elevated) return null;
  return (
    <Notice variant="warn" title="Abra o app como administrador para corrigir.">
      A leitura funciona normalmente, mas reiniciar o Spooler, limpar a fila, mudar portas, drivers e o registro exigem administrador.
      Feche o app e abra-o com "Executar como administrador" (o executável do app já pede isso ao abrir).
    </Notice>
  );
}

/** Motivo para desativar um botão (ou `undefined` se pode usar). */
export function blockReason(report: ScanReport | null, opts: { admin?: boolean; printer?: string | null; busy?: boolean } = {}): string | undefined {
  if (opts.busy) return "Aguarde a ação em andamento terminar.";
  if (!report) return "Escaneie as impressoras primeiro.";
  if (opts.admin && !report.elevated) return "Precisa do app aberto como administrador.";
  if (opts.printer === null) return "Selecione uma impressora na tabela.";
  return undefined;
}

const LEVEL_BADGE = { info: "neutral", success: "ok", warning: "warn", error: "error" } as const;
const LEVEL_LABEL = { info: "Info", success: "OK", warning: "Atenção", error: "Erro" } as const;

/** Registro de atividades da aba (o que foi executado, resultado e erros, com horário). */
export function ActivityLog() {
  const entries = useLogEntries().filter((e) => e.operation === OPERATION).slice(-60).reverse();
  return (
    <Panel title="Registro de atividades" icon="list" badge={<Badge kind="neutral">{entries.length}</Badge>} collapsible>
      {entries.length === 0 ? (
        <p className="text-dim text-small" style={{ margin: 0 }}>
          Nada foi executado ainda nesta sessão.
        </p>
      ) : (
        <ol className="printer-log" aria-label="Eventos mais recentes primeiro">
          {entries.map((e) => (
            <li key={e.id} className={`printer-log__item is-${e.level}`}>
              <time className="printer-log__time mono">{e.time.toLocaleTimeString("pt-BR", { hour12: false })}</time>
              <Badge kind={LEVEL_BADGE[e.level]}>{LEVEL_LABEL[e.level]}</Badge>
              <span className="printer-log__msg">{e.message}</span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

/** Pede ao App para reiniciar o PC (mesma confirmação e contagem do botão "Reiniciar PC" da barra lateral). */
export const requestRestart = () => window.dispatchEvent(new CustomEvent("jp:restart-request"));
