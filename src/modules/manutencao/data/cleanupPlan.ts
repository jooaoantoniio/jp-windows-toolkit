import type { DiskMediaType } from "../../../core/services/system/types";

export interface CleanupCategory {
  id: string;
  label: string;
  /** Local de referência (documentação). */
  location: string;
  requiresAdmin: boolean;
  note?: string;
}

/** Categorias que a Limpeza / Otimização poderá remover. Nenhuma contém arquivos pessoais. */
export const CLEANUP_CATEGORIES: CleanupCategory[] = [
  { id: "temp-usuario", label: "Temporários do usuário", location: "%TEMP%", requiresAdmin: false },
  { id: "temp-sistema", label: "Temporários do sistema", location: "%SystemRoot%\\Temp", requiresAdmin: true },
  {
    id: "wu-cache",
    label: "Cache de download do Windows Update",
    location: "%SystemRoot%\\SoftwareDistribution\\Download",
    requiresAdmin: true,
    note: "Exige parar o serviço do Windows Update durante a limpeza.",
  },
  { id: "miniaturas", label: "Cache de miniaturas", location: "%LOCALAPPDATA%\\Microsoft\\Windows\\Explorer (thumbcache)", requiresAdmin: false },
  { id: "relatorios-erro", label: "Relatórios de erro do Windows", location: "%ProgramData%\\Microsoft\\Windows\\WER", requiresAdmin: true },
];

/** Locais que NUNCA são incluídos na limpeza. */
export const PROTECTED_LOCATIONS: string[] = [
  "Documentos",
  "Área de Trabalho",
  "Downloads",
  "Imagens",
  "Vídeos",
  "Músicas",
  "Lixeira",
  "Pastas de outros usuários",
  "Arquivos de programas instalados",
  "Pontos de restauração",
];

export type OptimizationKind = "trim" | "defrag" | "none";

export interface OptimizationPlan {
  kind: OptimizationKind;
  label: string;
  reason: string;
}

/** Decide a otimização pelo tipo de unidade. Tipo desconhecido = nenhuma otimização. */
export function planOptimization(mediaType: DiskMediaType): OptimizationPlan {
  switch (mediaType) {
    case "SSD":
      return { kind: "trim", label: "TRIM (Otimizar)", reason: "SSD não deve ser desfragmentado." };
    case "HDD":
      return { kind: "defrag", label: "Desfragmentação", reason: "Disco mecânico se beneficia da desfragmentação." };
    default:
      return { kind: "none", label: "Nenhuma", reason: "Tipo não identificado: otimização bloqueada por segurança." };
  }
}
