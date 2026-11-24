import { useCallback, useState } from "react";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { useLog } from "../../../core/logging/LogProvider";
import { defaultProviderId, PROVIDERS, type ProviderId } from "../../../core/services/system/providers";
import { useSystemSnapshot } from "../../../core/services/system/useSystemSnapshot";

/**
 * Estado comum às telas que exibem dados do sistema (B1, C1, D8): provedor, demonstração e coleta.
 * `subject` nomeia a leitura nas mensagens do console.
 */
export function useSnapshotPage(subject?: string) {
  const { feature } = useCurrentFeature();
  const logger = useLog();
  // Desktop: leitura real; navegador: sem integração. A demonstração é sempre opcional.
  const [providerId, setProviderId] = useState<ProviderId>(defaultProviderId);
  const { snapshot, loading, refresh } = useSystemSnapshot(PROVIDERS[providerId], `[${feature.code}]`, subject);

  const setDemo = useCallback(
    (on: boolean) => {
      logger.info(`[${feature.code}] Dados de demonstração ${on ? "ativados" : "desativados"}.`, {
        tag: on ? "demo" : undefined,
      });
      setProviderId(on ? "demo" : defaultProviderId());
    },
    [feature.code, logger],
  );

  return {
    snapshot,
    loading,
    refresh: () => void refresh(),
    demo: providerId === "demo",
    setDemo,
  };
}
