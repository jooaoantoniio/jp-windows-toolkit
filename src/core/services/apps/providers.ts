/**
 * Camada de detecção de programas instalados. A interface só conhece
 * `AppDetectionProvider`. Nesta etapa não existe provedor que leia o Windows.
 */
import type { AppDetection, DetectionResult } from "./types";

export type AppProviderId = "none" | "demo";

export interface AppDetectionProvider {
  readonly id: AppProviderId;
  detect(appIds: string[]): Promise<DetectionResult>;
}

const notVerified = (appId: string): AppDetection => ({ appId, state: "nao-verificado", version: null });

/** Não verifica nada: todos os programas ficam "não verificados". */
export const noDetectionProvider: AppDetectionProvider = {
  id: "none",
  async detect(appIds) {
    return {
      source: "none",
      checkedAt: new Date().toISOString(),
      apps: Object.fromEntries(appIds.map((id) => [id, notVerified(id)])),
    };
  },
};

/**
 * Dados FICTÍCIOS para visualizar os três estados. Alterna os estados pela
 * posição do programa na lista, apenas para demonstração.
 */
export const demoDetectionProvider: AppDetectionProvider = {
  id: "demo",
  async detect(appIds) {
    const cycle: AppDetection["state"][] = ["instalado", "nao-instalado", "nao-verificado"];
    return {
      source: "demo",
      checkedAt: new Date().toISOString(),
      apps: Object.fromEntries(
        appIds.map((id, i) => {
          const state = cycle[i % cycle.length];
          return [id, { appId: id, state, version: state === "instalado" ? "0.0 (exemplo)" : null }];
        }),
      ),
    };
  },
};

export const APP_PROVIDERS: Record<AppProviderId, AppDetectionProvider> = {
  none: noDetectionProvider,
  demo: demoDetectionProvider,
};
