/**
 * E — regras puras das telas de impressoras: cor de cada impressora e serviço (verde/amarelo/vermelho),
 * textos dos códigos do Windows, análise da varredura e resumo da correção automática.
 */
import type { NetTest, PrinterInfo, ScanReport, ServiceInfo, Step } from "./api";

export type Tone = "ok" | "warn" | "error" | "neutral";

/** Win32_Printer.DetectedErrorState. 0 e 2 = sem erro. */
export const ERROR_STATE: Record<number, { label: string; tone: Tone }> = {
  0: { label: "Sem erro", tone: "ok" },
  1: { label: "Outro problema", tone: "warn" },
  2: { label: "Sem erro", tone: "ok" },
  3: { label: "Pouco papel", tone: "warn" },
  4: { label: "Sem papel", tone: "error" },
  5: { label: "Pouco toner/tinta", tone: "warn" },
  6: { label: "Sem toner/tinta", tone: "error" },
  7: { label: "Tampa aberta", tone: "error" },
  8: { label: "Papel atolado", tone: "error" },
  9: { label: "Offline", tone: "error" },
  10: { label: "Pede manutenção", tone: "error" },
  11: { label: "Bandeja de saída cheia", tone: "error" },
};

/** Win32_Printer.PrinterStatus. */
export const PRINTER_STATUS: Record<number, string> = {
  1: "Outro",
  2: "Desconhecido",
  3: "Pronta",
  4: "Imprimindo",
  5: "Aquecendo",
  6: "Impressão interrompida",
  7: "Offline",
};

const RANK: Record<Tone, number> = { neutral: 0, ok: 1, warn: 2, error: 3 };
const worst = (a: Tone, b: Tone): Tone => (RANK[b] > RANK[a] ? b : a);

export interface PrinterAssessment {
  tone: Tone;
  /** Motivos (para a coluna de status e para o resumo). */
  issues: string[];
}

/** Classifica uma impressora. `net` (opcional) é o teste de rede do IP dela. */
export function assessPrinter(p: PrinterInfo, net?: NetTest): PrinterAssessment {
  let tone: Tone = "ok";
  const issues: string[] = [];
  const add = (t: Tone, msg: string) => {
    tone = worst(tone, t);
    issues.push(msg);
  };
  if (p.workOffline) add("error", "Marcada como \"Usar impressora offline\"");
  if (p.printerStatus === 7) add("error", "Windows informa: offline");
  const err = p.errorState === null ? undefined : ERROR_STATE[p.errorState];
  if (err && err.tone !== "ok" && !(p.errorState === 9 && p.printerStatus === 7)) add(err.tone, err.label);
  if (p.jobs.problem > 0) add("error", `${p.jobs.problem} trabalho(s) travado(s) ou com erro na fila`);
  else if (p.jobs.total > 0) add("warn", `${p.jobs.total} trabalho(s) na fila`);
  if (net && p.ip === net.ip) {
    const open = net.ports.filter((x) => x.open).map((x) => x.port);
    if (!net.ping && open.length === 0) add("error", `Não responde na rede (${net.ip})`);
    else if (open.length === 0) add("warn", "Responde ao ping, mas nenhuma porta de impressão (9100, 515, 631) está aberta");
  }
  return { tone, issues };
}

/** Spooler parado = erro; serviços de descoberta parados = atenção (só afetam encontrar impressoras na rede). */
export function assessService(s: ServiceInfo): Tone {
  if (s.status === "NotFound") return "neutral";
  if (s.status === "Running") return "ok";
  if (s.name === "Spooler") return "error";
  // PrintNotify inicia sozinho quando é necessário: parado é normal.
  if (s.name === "PrintNotify") return "neutral";
  return "warn";
}

export const SERVICE_LABEL: Record<string, string> = {
  Spooler: "Spooler de Impressão",
  PrintNotify: "Notificações da impressora",
  FDResPub: "Publicação de descoberta",
  fdPHost: "Host de descoberta",
  SSDPSRV: "Descoberta SSDP",
  upnphost: "Host UPnP",
};

export const STATUS_PT: Record<string, string> = {
  Running: "Em execução",
  Stopped: "Parado",
  StartPending: "Iniciando",
  StopPending: "Parando",
  Paused: "Pausado",
  NotFound: "Não existe",
};

export const TONE_BADGE: Record<Tone, "ok" | "warn" | "error" | "neutral"> = { ok: "ok", warn: "warn", error: "error", neutral: "neutral" };

/** Situação geral da varredura (para o selo do painel). */
export function overallTone(scan: ScanReport, nets: NetTest[] = []): Tone {
  let t: Tone = "ok";
  for (const s of scan.services) t = worst(t, assessService(s) === "error" ? "error" : "ok");
  for (const p of scan.printers) t = worst(t, assessPrinter(p, nets.find((n) => n.ip === p.ip)).tone);
  return t;
}

/** IPs a testar (únicos). */
export const printerIps = (scan: ScanReport): string[] => [...new Set(scan.printers.map((p) => p.ip).filter((ip): ip is string => ip !== null))];

/** O que pode estar errado antes da correção automática (a partir da varredura). */
export function detectProblems(scan: ScanReport): string[] {
  const out: string[] = [];
  const spooler = scan.services.find((s) => s.name === "Spooler");
  if (spooler && spooler.status !== "Running") out.push(`Spooler de Impressão ${STATUS_PT[spooler.status]?.toLowerCase() ?? spooler.status}.`);
  if (spooler?.startType === "Disabled") out.push("Spooler de Impressão desativado.");
  if (scan.spoolFiles) out.push(`${scan.spoolFiles} arquivo(s) de trabalhos na pasta do spool.`);
  for (const p of scan.printers) {
    if (p.workOffline) out.push(`"${p.name}" no modo "Usar impressora offline".`);
    if (p.jobs.problem > 0) out.push(`"${p.name}" com ${p.jobs.problem} trabalho(s) travado(s).`);
  }
  return out;
}

/** Sugestões manuais para impressoras que não responderam na rede. */
export function networkAdvice(scan: ScanReport, nets: NetTest[]): string[] {
  const out: string[] = [];
  for (const n of nets) {
    const open = n.ports.some((p) => p.open);
    if (n.ping || open) continue;
    const names = scan.printers.filter((p) => p.ip === n.ip).map((p) => `"${p.name}"`).join(", ");
    out.push(`${names} (${n.ip}) não respondeu: confira se a impressora está ligada, se o IP mudou (veja o IP no painel dela ou imprima a página de configuração) e se ela está na mesma rede deste computador. Se o IP mudou, use "Recriar porta com IP novo" em Correções avançadas.`);
  }
  return out;
}

/** Sugestões de correções de registro (nunca aplicadas automaticamente). */
export function registryAdvice(scan: ScanReport): string[] {
  const shared = scan.printers.filter((p) => p.network);
  if (shared.length === 0) return [];
  return [
    `Há impressora(s) compartilhada(s) de outro computador (${shared.map((p) => `"${p.name}"`).join(", ")}). Se aparecer o erro 0x0000011b, 0x00000709 ou 0x00000bcb ao imprimir ou conectar, use a correção correspondente em Correções avançadas.`,
  ];
}

/** Junta os passos de várias ações (para o resumo). */
export const failedSteps = (steps: Step[]) => steps.filter((s) => s.level === "error").map((s) => s.message);
