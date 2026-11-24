import type { BadgeKind } from "../../components/feature/Badge";
import type { AppInstallState, DetectionSource } from "./types";

const REAL: Record<AppInstallState, { label: string; kind: BadgeKind }> = {
  instalado: { label: "Instalado (verificado)", kind: "real" },
  "nao-instalado": { label: "Disponível para download", kind: "ok" },
  "nao-verificado": { label: "Não verificado", kind: "pending" },
};

/**
 * Rótulo e cor do estado de instalação.
 * "Verificado" e o selo de dado real só aparecem quando a fonte é `real`;
 * dados de demonstração são sempre rotulados como exemplo.
 */
export function installStateLabel(state: AppInstallState, source: DetectionSource): { label: string; kind: BadgeKind } {
  if (state === "nao-verificado" || source === "real") return REAL[state];
  if (source === "demo") {
    return state === "instalado"
      ? { label: "Instalado (exemplo)", kind: "example" }
      : { label: "Disponível para download (exemplo)", kind: "example" };
  }
  // Fonte "none" nunca deveria trazer estado verificado; por segurança, não afirma nada.
  return REAL["nao-verificado"];
}
