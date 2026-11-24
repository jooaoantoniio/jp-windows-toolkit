/**
 * C2 — regras puras da tela: situação de cada unidade, orientações para quem vai formatar ou trocar
 * hardware, texto para copiar/salvar e o fluxo de consulta (com registro no console).
 * Nenhuma chave de recuperação é lida: só o TIPO dos protetores.
 */
import type { BadgeKind } from "../../components/feature/Badge";
import type { LogOptions } from "../../logging/LogProvider";
import type { BitlockerResult } from "./api";
import type { BitlockerReport, BitlockerVolume, ProtectorType } from "./types";

export type VolumeState = "protected" | "suspended" | "encrypting" | "decrypting" | "paused" | "locked" | "off" | "unknown";

export const STATE_META: Record<VolumeState, { label: string; kind: BadgeKind; detail: string }> = {
  protected: { label: "Protegido", kind: "ok", detail: "Criptografado e com a proteção ativa." },
  suspended: { label: "Suspenso", kind: "warn", detail: "Criptografado, mas a proteção está suspensa: os dados estão acessíveis sem a chave até a proteção ser retomada." },
  encrypting: { label: "Criptografando", kind: "warn", detail: "A criptografia está em andamento." },
  decrypting: { label: "Descriptografando", kind: "warn", detail: "A criptografia está sendo removida." },
  paused: { label: "Em pausa", kind: "warn", detail: "A criptografia ou descriptografia foi pausada antes de terminar." },
  locked: { label: "Bloqueado", kind: "warn", detail: "A unidade está bloqueada: é preciso desbloqueá-la para acessar os dados." },
  off: { label: "Desativado", kind: "neutral", detail: "Sem criptografia BitLocker." },
  unknown: { label: "Não identificado", kind: "pending", detail: "O Windows não informou o estado desta unidade." },
};

export function volumeState(v: BitlockerVolume): VolumeState {
  if (v.lock === "locked") return "locked";
  switch (v.conversion) {
    case "encrypting":
      return "encrypting";
    case "decrypting":
      return "decrypting";
    case "encrypting-paused":
    case "decrypting-paused":
      return "paused";
    case "decrypted":
      return "off";
    case "encrypted":
      return v.protection === "on" ? "protected" : v.protection === "off" ? "suspended" : "unknown";
    default:
      return "unknown";
  }
}

export const PROTECTOR_LABEL: Record<ProtectorType, string> = {
  tpm: "TPM",
  "external-key": "Chave externa (USB)",
  "recovery-password": "Senha de recuperação (chave numérica)",
  "tpm-pin": "TPM + PIN",
  "tpm-key": "TPM + chave de inicialização",
  "tpm-pin-key": "TPM + PIN + chave de inicialização",
  "public-key": "Chave pública",
  password: "Senha",
  "tpm-certificate": "TPM + certificado",
  cng: "Certificado (CNG)",
  unknown: "Tipo não identificado",
};

export const hasRecoveryKey = (v: BitlockerVolume) => v.protectors.includes("recovery-password");
const usesTpm = (v: BitlockerVolume) => v.protectors.some((p) => p.startsWith("tpm"));
const isEncrypted = (v: BitlockerVolume) => ["protected", "suspended", "locked", "encrypting", "paused"].includes(volumeState(v));

/** Texto de "descrição" do estado, incluindo o percentual quando a criptografia está em andamento. */
export function stateText(v: BitlockerVolume): string {
  const s = volumeState(v);
  const pct = v.percent !== null && (s === "encrypting" || s === "decrypting" || s === "paused") ? ` (${v.percent}%)` : "";
  return `${STATE_META[s].label}${pct}`;
}

/** Orientações para formatar ou trocar hardware. Nunca citam o valor de nenhuma chave. */
export function formatTips(report: BitlockerReport, systemDrive: string | null): string[] {
  const tips: string[] = [];
  const enc = report.volumes.filter(isEncrypted);
  if (enc.length === 0) {
    tips.push("Nenhuma unidade está criptografada com BitLocker: formatar ou trocar hardware não exige chave de recuperação.");
    return tips;
  }
  const names = (list: BitlockerVolume[]) => list.map((v) => v.drive).join(", ");
  const noKey = enc.filter((v) => !hasRecoveryKey(v));
  const withKey = enc.filter(hasRecoveryKey);
  if (withKey.length) {
    tips.push(`Existe chave de recuperação cadastrada em ${names(withKey)}. Confirme com o cliente onde ela está (conta Microsoft, impressa, arquivo ou domínio) ANTES de formatar ou trocar a placa-mãe. O app não exibe a chave.`);
  }
  if (noKey.length) {
    tips.push(`Em ${names(noKey)} NÃO há protetor de chave de recuperação: se o TPM ou o hardware mudar, os dados podem ficar inacessíveis. Faça backup antes de qualquer alteração.`);
  }
  if (enc.some(usesTpm)) {
    tips.push("A criptografia usa o TPM da placa-mãe: trocar a placa-mãe, atualizar a BIOS ou alterar o modo de inicialização pode exigir a chave de recuperação na próxima inicialização.");
  }
  const suspended = enc.filter((v) => volumeState(v) === "suspended");
  if (suspended.length) {
    tips.push(`A proteção de ${names(suspended)} está suspensa: os dados estão acessíveis sem chave, mas retome a proteção ao terminar o serviço.`);
  }
  const locked = enc.filter((v) => volumeState(v) === "locked");
  if (locked.length) tips.push(`${names(locked)} está bloqueada: peça a senha ou a chave de recuperação ao cliente para acessar os dados.`);
  const inProgress = enc.filter((v) => ["encrypting", "paused"].includes(volumeState(v)));
  if (inProgress.length) tips.push(`Não formate nem desligue o computador durante a conversão de ${names(inProgress)}: aguarde terminar ou retome a conversão.`);
  const sys = systemDrive ? enc.find((v) => v.drive === systemDrive) : undefined;
  if (sys) tips.push(`A unidade do Windows (${sys.drive}) está criptografada: para reinstalar o Windows nela, será preciso desbloqueá-la ou apagá-la com a chave de recuperação.`);
  return tips;
}

export type BitlockerReadState =
  | { status: "never" }
  | { status: "ok"; report: BitlockerReport }
  | { status: "error"; code: string; message: string }
  | { status: "unavailable"; message: string };

type Log = (message: string, options?: LogOptions) => void;
export interface BitlockerLogger {
  info: Log;
  success: Log;
  warning: Log;
  error: Log;
}

/** Fluxo de "Consultar BitLocker": registra início e resultado (nunca chaves). */
export async function loadBitlocker(query: () => Promise<BitlockerResult>, log: BitlockerLogger, prefix: string): Promise<BitlockerReadState> {
  const op = { operation: "bitlocker" };
  log.info(`${prefix} Consulta do BitLocker iniciada (somente leitura; nenhuma chave de recuperação é lida).`, op);
  const r = await query();
  if (r.status === "unavailable") {
    log.warning(`${prefix} Consultar BitLocker: ${r.message}`, { ...op, tag: "indisponivel" });
    return { status: "unavailable", message: r.message };
  }
  if (r.status === "error") {
    const line = `${prefix} Consulta do BitLocker não concluída (${r.code}): ${r.message}`;
    if (r.code === "ELEVATION_REQUIRED" || r.code === "NOT_SUPPORTED") log.warning(line, op);
    else log.error(line, op);
    return { status: "error", code: r.code, message: r.message };
  }
  const states = r.report.volumes.map((v) => `${v.drive} ${stateText(v)}`).join("; ");
  log.success(`${prefix} Consulta concluída: ${r.report.volumes.length} unidade(s)${states ? ` — ${states}` : ""}.`, op);
  if (r.report.failed > 0) log.warning(`${prefix} ${r.report.failed} unidade(s) listada(s) pelo Windows não puderam ser lidas.`, op);
  return { status: "ok", report: r.report };
}

/** Texto para copiar/salvar. Não contém chaves de recuperação nem senhas. */
export function buildBitlockerReport(report: BitlockerReport, systemDrive: string | null): string {
  const when = new Date(report.readAtMs).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const lines = [
    "JP Windows Toolkit — BitLocker",
    `${report.computer ? `Computador: ${report.computer} | ` : ""}Lido em: ${when}`,
    "=".repeat(54),
    "",
  ];
  if (report.volumes.length === 0) lines.push("Nenhuma unidade encontrada pelo Windows.");
  for (const v of report.volumes) {
    lines.push(`- ${v.drive}${v.drive === systemDrive ? " (Windows)" : ""}: ${stateText(v)}`);
    if (v.method) lines.push(`    Método de criptografia: ${v.method}`);
    if (v.protectors.length) lines.push(`    Protetores: ${v.protectors.map((p) => PROTECTOR_LABEL[p]).join(", ")}`);
    else if (isEncrypted(v)) lines.push("    Protetores: nenhum informado");
  }
  if (report.failed > 0) lines.push("", `${report.failed} unidade(s) não puderam ser lidas.`);
  lines.push("", "Antes de formatar ou trocar hardware:", ...formatTips(report, systemDrive).map((t) => `- ${t}`));
  lines.push("", "Chaves de recuperação e senhas nunca são lidas nem exibidas; somente os tipos de protetor.");
  return lines.join("\n");
}

export function bitlockerFileName(report: BitlockerReport): string {
  const pc = (report.computer ?? "").replace(/[^A-Za-z0-9_-]/g, "") || "PC";
  const d = new Date(report.readAtMs);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `BitLocker_${pc}_${date}.txt`;
}

export const ELEVATION_STEPS = [
  "Feche o JP Windows Toolkit.",
  'Clique com o botão direito no atalho do app e escolha "Executar como administrador".',
  "Confirme o aviso do Windows, abra esta função de novo e clique em \"Consultar BitLocker\".",
];
