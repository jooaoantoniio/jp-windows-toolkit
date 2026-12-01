/**
 * B4 — regras puras da tela: resumo do estado, orientações para o técnico, texto para copiar/salvar
 * e o fluxo de leitura (com registro no console). Separado da tela para ser testado.
 */
import type { BadgeKind } from "../../components/feature/Badge";
import type { LogOptions } from "../../logging/LogProvider";
import { formatUptime } from "../system/report";
import type { LicenseResult } from "./api";
import type { LicenseInfo, LicenseStatus } from "./types";

export const STATUS_META: Record<LicenseStatus, { label: string; kind: BadgeKind; title: string }> = {
  licensed: { label: "Ativado", kind: "ok", title: "O Windows está ativado." },
  grace: { label: "Período de carência", kind: "warn", title: "O Windows está em período de carência." },
  notification: { label: "Não ativado", kind: "error", title: "O Windows não está ativado." },
  unlicensed: { label: "Sem licença", kind: "error", title: "O Windows não tem licença." },
  unknown: { label: "Não identificado", kind: "pending", title: "O estado da licença não foi identificado." },
};

/** "em 179 dias, 23 h 59 min" a partir de minutos; vazio se não houver prazo. */
export function remainingText(minutes: number | null): string | null {
  return minutes === null ? null : formatUptime(minutes * 60);
}

export const hex = (code: number) => `0x${code.toString(16).toUpperCase().padStart(8, "0")}`;

/** Explicação do estado (uma frase) para a tela e para o texto salvo. */
export function statusDetail(l: LicenseInfo): string {
  const left = remainingText(l.remainingMinutes);
  switch (l.status) {
    case "licensed":
      return left
        ? `Ativação com prazo: restam ${left}. Em licenças de volume (KMS) ela é renovada sozinha quando o computador alcança o servidor da empresa.`
        : "Ativado, sem prazo de validade informado pelo Windows.";
    case "grace":
      return `Período de carência${left ? `: restam ${left}` : ""}. Ative o Windows antes do fim para evitar restrições.`;
    case "notification":
      return "O Windows mostra avisos de ativação e limita a personalização. Ative em Configurações > Sistema > Ativação (ou na tela B4, Licença e Ativação, do Toolkit).";
    case "unlicensed":
      return "Nenhuma licença válida foi encontrada para esta edição do Windows.";
    default:
      return "O Windows retornou um estado de licença desconhecido.";
  }
}

/** Orientações para quem vai formatar, conforme o tipo de licença e a chave no firmware. Nunca citam a chave. */
export function formatTips(l: LicenseInfo): string[] {
  const tips: string[] = [];
  if (l.firmwareKey === true) {
    tips.push("Há uma chave OEM gravada na placa-mãe: reinstalar a MESMA edição do Windows costuma ativar sozinho (sem digitar chave). Confirme a edição abaixo.");
  } else if (l.firmwareKey === false) {
    tips.push("Não há chave gravada na placa-mãe. Antes de formatar, confirme como o Windows será reativado (licença digital da conta Microsoft ou chave do cliente).");
  }
  const raw = (l.channelRaw ?? "").toUpperCase();
  if (raw === "RETAIL") tips.push("Licença de varejo (Retail): fica vinculada ao cliente e pode ser reativada após trocar peças.");
  else if (raw.startsWith("OEM")) tips.push("Licença OEM: vinculada à placa-mãe deste computador. Trocar a placa pode exigir uma nova licença.");
  else if (raw.includes("KMS") || raw.includes("MAK") || raw.startsWith("VOLUME")) tips.push("Licença de volume (empresa): a reativação depende do servidor ou da chave da empresa.");
  if (l.status !== "licensed") tips.push("O Windows não está ativado agora: resolva a ativação antes ou depois de formatar, conforme o caso.");
  if (l.editionId) tips.push(`Reinstale a mesma edição (${l.productName ?? l.editionId}) para a licença atual ser reconhecida.`);
  return tips;
}

export type LicenseReadState =
  | { status: "never" }
  | { status: "ok"; license: LicenseInfo }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

type Log = (message: string, options?: LogOptions) => void;
export interface LicenseLogger {
  info: Log;
  success: Log;
  warning: Log;
  error: Log;
}

/** Fluxo de "Verificar licença": consulta e registra início e resultado (nunca a chave). */
export async function loadLicense(query: () => Promise<LicenseResult>, log: LicenseLogger, prefix: string): Promise<LicenseReadState> {
  const op = { operation: "licenca" };
  log.info(`${prefix} Leitura da licença do Windows iniciada (somente leitura; a chave de produto não é lida).`, op);
  const r = await query();
  if (r.status === "unavailable") {
    log.warning(`${prefix} Verificar licença: ${r.message}`, { ...op, tag: "indisponivel" });
    return { status: "unavailable", message: r.message };
  }
  if (r.status === "error") {
    log.error(`${prefix} Falha ao ler a licença: ${r.message}`, op);
    return { status: "error", message: r.message };
  }
  const l = r.license;
  const line = `${prefix} Licença: ${STATUS_META[l.status].label}${l.channel ? ` · ${l.channel}` : ""}.`;
  if (l.status === "licensed") log.success(line, op);
  else log.warning(line, op);
  return { status: "ok", license: l };
}

/** Texto para copiar/salvar. Não contém chave de produto (nem parcial). */
export function buildLicenseReport(l: LicenseInfo): string {
  const when = new Date(l.readAtMs).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const lines = [
    "JP Windows Toolkit — Licença do Windows",
    `${l.computer ? `Computador: ${l.computer} | ` : ""}Lido em: ${when}`,
    "=".repeat(54),
    "",
    `Edição: ${l.productName ?? "—"}${l.editionId ? ` (${l.editionId})` : ""}`,
    `Versão: ${l.displayVersion ?? "—"} | Build: ${l.build ?? "—"}`,
    `Situação: ${STATUS_META[l.status].label}`,
    `Detalhe: ${statusDetail(l)}`,
    `Tipo de licença: ${l.channel ?? "não informado"}${l.channelRaw ? ` [${l.channelRaw}]` : ""}`,
    `Chave OEM no firmware (BIOS/UEFI): ${l.firmwareKey === null ? "não verificado" : l.firmwareKey ? "sim" : "não detectada"}`,
  ];
  if (l.status !== "licensed" && l.reasonCode !== null) lines.push(`Código do motivo: ${hex(l.reasonCode)}`);
  const tips = formatTips(l);
  if (tips.length) lines.push("", "Antes de formatar:", ...tips.map((t) => `- ${t}`));
  lines.push("", "A chave de produto não é lida nem exibida (nem parcialmente).");
  return lines.join("\n");
}

export function licenseFileName(l: LicenseInfo): string {
  const pc = (l.computer ?? "").replace(/[^A-Za-z0-9_-]/g, "") || "PC";
  const d = new Date(l.readAtMs);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `Licenca_${pc}_${date}.txt`;
}
