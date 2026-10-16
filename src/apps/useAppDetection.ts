import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLog } from "../logging/LogProvider";
import { APP_PROVIDERS, type AppProviderId } from "./providers";
import type { DetectionResult } from "./types";

/** Verifica o estado de instalação dos programas pelo provedor escolhido e registra no console. */
export function useAppDetection(appIds: string[], logPrefix: string) {
  const logger = useLog();
  const [providerId, setProviderId] = useState<AppProviderId>("none");
  const [result, setResult] = useState<DetectionResult | null>(null);
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);
  const key = appIds.join("|");
  // `ids` muda só quando a lista muda de verdade, não a cada renderização.
  const ids = useMemo(() => key.split("|").filter(Boolean), [key]);

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const r = await APP_PROVIDERS[providerId].detect(ids);
      if (id !== requestId.current) return;
      setResult(r);
      if (r.source === "demo") {
        logger.info(`${logPrefix} Estados de instalação de demonstração carregados (fictícios).`, { tag: "demo" });
      } else if (r.source === "none") {
        logger.warning(`${logPrefix} Programas não verificados: detecção de instalação ainda não implementada.`, {
          tag: "indisponivel",
        });
      } else {
        logger.success(`${logPrefix} Verificação de programas concluída.`);
      }
    } catch (err) {
      if (id === requestId.current) logger.error(`${logPrefix} Falha ao verificar programas: ${String(err)}`);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [providerId, ids, logPrefix, logger]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const setDemo = useCallback(
    (on: boolean) => {
      logger.info(`${logPrefix} Dados de demonstração ${on ? "ativados" : "desativados"}.`, { tag: on ? "demo" : undefined });
      setProviderId(on ? "demo" : "none");
    },
    [logPrefix, logger],
  );

  return { result, loading, refresh: () => void refresh(), demo: providerId === "demo", setDemo };
}
