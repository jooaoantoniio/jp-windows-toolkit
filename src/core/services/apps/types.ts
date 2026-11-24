/**
 * Estado de instalação de um programa:
 * - `instalado`: verificado no sistema;
 * - `nao-instalado`: verificado como ausente (disponível para download na página oficial);
 * - `nao-verificado`: nenhuma verificação foi feita. É o estado padrão: o app
 *   nunca afirma que um programa está (ou não está) instalado sem verificar.
 */
export type AppInstallState = "instalado" | "nao-instalado" | "nao-verificado";

export interface AppDetection {
  appId: string;
  state: AppInstallState;
  /** Versão instalada, quando verificada. */
  version: string | null;
}

/** `real` = verificado no Windows; `demo` = fictício; `none` = nada verificado. */
export type DetectionSource = "real" | "demo" | "none";

export interface DetectionResult {
  source: DetectionSource;
  checkedAt: string;
  apps: Record<string, AppDetection>;
}
