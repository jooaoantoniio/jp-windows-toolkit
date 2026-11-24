/**
 * A6 — fluxo do botão "Ler discos": consulta o backend e registra início, conclusão e erros no console.
 * Separado da tela para ser testado com uma consulta simulada.
 */
import type { LogOptions } from "../../logging/LogProvider";
import type { HealthResult } from "./api";
import { assessDisk, HEALTH_STATUS } from "./assess";
import type { DiskHealthReport } from "./types";

export type ReadState =
  | { status: "never" }
  | { status: "loading" }
  | { status: "ok"; report: DiskHealthReport }
  | { status: "error"; message: string }
  | { status: "unavailable"; message: string };

type Log = (message: string, options?: LogOptions) => void;
export interface ReadLogger {
  info: Log;
  success: Log;
  warning: Log;
  error: Log;
}

const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`;

export async function readDisks(query: () => Promise<HealthResult>, log: ReadLogger, prefix: string): Promise<ReadState> {
  log.info(`${prefix} Leitura de discos iniciada (somente consultas, sem escrita).`, { operation: "saude-hd" });
  const r = await query();
  if (r.status === "unavailable") {
    log.warning(`${prefix} Ler discos: ${r.message}`, { tag: "indisponivel", operation: "saude-hd" });
    return { status: "unavailable", message: r.message };
  }
  if (r.status === "error") {
    log.error(`${prefix} Falha ao ler os discos: ${r.message}`, { operation: "saude-hd" });
    return { status: "error", message: r.message };
  }

  const disks = r.report.disks;
  const assessed = disks.map((d) => ({ d, a: assessDisk(d) }));
  const count = (st: string) => assessed.filter((x) => x.a.status === st).length;
  const withData = disks.filter((d) => d.smart.status === "available").length;
  log.success(
    `${prefix} Leitura concluída: ${plural(disks.length, "disco", "discos")}; S.M.A.R.T. lido em ${withData}, ` +
      `não suportado em ${count("nao-suportado")}, exige administrador em ${count("sem-permissao")}, erro em ${count("erro")}.`,
    { operation: "saude-hd" },
  );
  for (const { d, a } of assessed) {
    const name = `Disco ${d.number} (${d.model ?? "modelo não informado"})`;
    if (a.status === "critico" || a.status === "atencao") {
      log.warning(`${prefix} ${name}: ${HEALTH_STATUS[a.status].label}. ${a.reasons.join(" ")}`, { operation: "saude-hd" });
    } else if (a.status === "erro") {
      log.error(`${prefix} ${name}: ${d.smart.detail ?? "falha na consulta."}`, { operation: "saude-hd" });
    } else if (a.status === "sem-permissao") {
      log.warning(`${prefix} ${name}: consulta exige administrador (não solicitado).`, { tag: "indisponivel", operation: "saude-hd" });
    }
  }
  return { status: "ok", report: r.report };
}
