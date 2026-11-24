/**
 * A6 — avaliação do que foi lido (função pura).
 *
 * Princípios:
 * - Só conclui algo a partir de dados realmente informados pelo disco.
 * - Nunca diz "saudável": o melhor resultado é "Sem alertas" (o disco não prevê falha e os
 *   contadores lidos estão zerados), o que NÃO garante a saúde do disco.
 * - Sem indicador do próprio disco, o estado é "Não verificado".
 */
import type { BadgeKind } from "../../components/feature/Badge";
import type { DiskHealth, HealthMetrics } from "./types";

export type DiskHealthStatus = "nao-verificado" | "sem-alerta" | "atencao" | "critico" | "nao-suportado" | "sem-permissao" | "erro";

export const HEALTH_STATUS: Record<DiskHealthStatus, { label: string; kind: BadgeKind; detail: string }> = {
  "nao-verificado": {
    label: "Não verificado",
    kind: "pending",
    detail: "Nenhuma leitura S.M.A.R.T. conclusiva. Nenhuma conclusão sobre a saúde do disco.",
  },
  "sem-alerta": {
    label: "Sem alertas",
    kind: "ok",
    detail: "O disco não prevê falha e os contadores informados estão zerados. Isso não garante a saúde do disco.",
  },
  atencao: { label: "Atenção", kind: "warn", detail: "Contadores de erro ou desgaste acima de zero. Faça backup e acompanhe." },
  critico: { label: "Crítico", kind: "error", detail: "O próprio disco prevê falha ou emite aviso crítico. Faça backup imediatamente." },
  "nao-suportado": {
    label: "Não suportado",
    kind: "neutral",
    detail: "O disco, o driver ou a interface (ex.: USB) não oferece a consulta S.M.A.R.T.",
  },
  "sem-permissao": {
    label: "Requer administrador",
    kind: "warn",
    detail: "O Windows só libera esta consulta para administradores. O app não solicita elevação nesta versão.",
  },
  erro: { label: "Erro na leitura", kind: "error", detail: "A consulta falhou. Nenhum dado deste disco é exibido." },
};

export interface Assessment {
  status: DiskHealthStatus;
  /** Motivos que levaram a "Atenção"/"Crítico". */
  reasons: string[];
  /** Contadores importantes que o disco não informou (exibidos como "Não informado"). */
  missing: string[];
}

const fmt = (n: number) => n.toLocaleString("pt-BR");

/** Contadores que, acima de zero, indicam problema (rótulo, chave). */
const COUNTERS: [string, keyof HealthMetrics][] = [
  ["setor(es) realocado(s)", "reallocatedSectors"],
  ["setor(es) pendente(s)", "pendingSectors"],
  ["setor(es) incorrigível(is)", "uncorrectableSectors"],
  ["erro(s) incorrigível(is) relatado(s)", "reportedUncorrectable"],
  ["erro(s) de mídia (NVMe)", "mediaErrors"],
  ["erro(s) de comunicação (CRC) — verifique cabo e porta", "crcErrors"],
];

/** Contadores ATA esperados que muitos SSDs simplesmente não informam. */
const ATA_KEY_COUNTERS: [string, keyof HealthMetrics][] = [
  ["setores realocados", "reallocatedSectors"],
  ["setores pendentes", "pendingSectors"],
  ["setores incorrigíveis", "uncorrectableSectors"],
];

export function assessDisk(d: DiskHealth): Assessment {
  const s = d.smart;
  if (s.status === "unsupported") return { status: "nao-suportado", reasons: [], missing: [] };
  if (s.status === "needsAdmin") return { status: "sem-permissao", reasons: [], missing: [] };
  if (s.status === "error") return { status: "erro", reasons: [], missing: [] };

  const m = s.metrics;
  const critical: string[] = [];
  const warn: string[] = [];
  if (s.predictFailure === true) critical.push("O próprio disco prevê falha (indicador S.M.A.R.T.).");
  if (m.criticalWarning !== null && m.criticalWarning > 0) critical.push(`Aviso crítico NVMe ativo (código ${m.criticalWarning}).`);
  for (const [label, key] of COUNTERS) {
    const v = m[key];
    if (v !== null && v > 0) warn.push(`${fmt(v)} ${label}.`);
  }
  if (m.percentageUsed !== null && m.percentageUsed >= 90) warn.push(`Vida útil estimada consumida: ${m.percentageUsed}%.`);

  const missing = s.source === "ata-smart" ? ATA_KEY_COUNTERS.filter(([, k]) => m[k] === null).map(([l]) => l) : [];
  if (critical.length) return { status: "critico", reasons: [...critical, ...warn], missing };
  if (warn.length) return { status: "atencao", reasons: warn, missing };
  // "Sem alertas" exige o indicador do próprio disco (falha prevista = não, ou aviso crítico NVMe = 0).
  const hasIndicator = s.predictFailure === false || m.criticalWarning === 0;
  return { status: hasIndicator ? "sem-alerta" : "nao-verificado", reasons: [], missing };
}
