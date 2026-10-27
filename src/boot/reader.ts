/**
 * A3 — fluxo do botão "Carregar lista": consulta o backend e registra início, conclusão,
 * falta de permissão e erros no console. Separado da tela para ser testado.
 */
import type { LogOptions } from "../logging/LogProvider";
import type { BcdResult } from "./api";
import type { BcdReport, BootEntry } from "./types";

export type BootReadState =
  | { status: "never" }
  | { status: "ok"; report: BcdReport }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

type Log = (message: string, options?: LogOptions) => void;
export interface BootLogger {
  info: Log;
  success: Log;
  warning: Log;
  error: Log;
}

export const entryName = (e: BootEntry) => e.description ?? e.alias ?? e.id;

export async function loadBootEntries(query: () => Promise<BcdResult>, log: BootLogger, prefix: string): Promise<BootReadState> {
  const op = { operation: "remover-boot" };
  log.info(`${prefix} Leitura das entradas de inicialização (BCD) iniciada — somente leitura.`, op);
  const r = await query();
  if (r.status === "unavailable") {
    log.warning(`${prefix} Carregar lista: ${r.message}`, { ...op, tag: "indisponivel" });
    return { status: "unavailable", message: r.message };
  }
  if (r.status === "error") {
    log.error(`${prefix} Falha ao ler as entradas de inicialização: ${r.message}`, op);
    return { status: "error", message: r.message };
  }

  const rep = r.report;
  switch (rep.status) {
    case "needsAdmin":
      log.warning(`${prefix} BCD não lido: requer administrador (o app não solicita elevação).`, { ...op, tag: "indisponivel" });
      break;
    case "unsupported":
      log.warning(`${prefix} BCD indisponível: ${rep.detail ?? "armazenamento não encontrado."}`, op);
      break;
    case "error":
      log.error(`${prefix} ${rep.detail ?? "Falha ao ler o BCD."}`, op);
      break;
    case "ok": {
      const inMenu = rep.entries.filter((e) => e.menuPosition !== null).length;
      const current = rep.entries.find((e) => e.isCurrent);
      const def = rep.entries.find((e) => e.isDefault);
      const removable = rep.entries.filter((e) => e.removable).length;
      log.success(
        `${prefix} ${rep.entries.length} entrada(s) lida(s), ${inMenu} no menu do Windows. ` +
          `Atual: ${current ? entryName(current) : "não identificada"}. Padrão: ${def ? entryName(def) : "não informada"}. ` +
          `Proteções: ${rep.entries.length - removable} protegida(s), ${removable} elegível(is) para remoção (exige cópia de segurança e confirmação).`,
        op,
      );
      if (rep.currentId && !rep.currentFound) {
        log.warning(`${prefix} A entrada desta inicialização (${rep.currentId}) não foi encontrada no BCD lido.`, op);
      }
      break;
    }
  }
  return { status: "ok", report: rep };
}
