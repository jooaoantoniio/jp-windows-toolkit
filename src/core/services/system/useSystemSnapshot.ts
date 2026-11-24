import { useCallback, useEffect, useRef, useState } from "react";
import { useLog } from "../../logging/LogProvider";
import type { SystemInfoProvider } from "./providers";
import type { SystemCategory, SystemSnapshot } from "./types";

const CATEGORIES: SystemCategory[] = [
  "windows",
  "cpu",
  "memory",
  "motherboard",
  "disks",
  "volumes",
  "network",
  "computerName",
  "privileges",
  "gpu",
  "uptime",
  "battery",
];

export function countAvailable(snapshot: SystemSnapshot): number {
  return CATEGORIES.filter((c) => snapshot[c].status === "available").length;
}

export const CATEGORY_COUNT = CATEGORIES.length;

/**
 * Executa a coleta do provedor e registra o resultado no console.
 * `subject` nomeia a leitura nas mensagens (ex.: "Diagnóstico", "Leitura dos adaptadores de rede").
 */
export function useSystemSnapshot(provider: SystemInfoProvider, logPrefix: string, subject = "Diagnóstico") {
  const logger = useLog();
  const [snapshot, setSnapshot] = useState<SystemSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const result = await provider.collect();
      if (id !== requestId.current) return; // uma coleta mais nova já foi iniciada
      setSnapshot(result);

      const count = `${countAvailable(result)}/${CATEGORY_COUNT} categorias`;
      if (result.source === "demo") {
        logger.info(`${logPrefix} ${subject}: dados de demonstração carregados (${count}). Valores fictícios.`, {
          tag: "demo",
        });
      } else if (result.source === "none") {
        // Termos sem flexão de gênero, pois `subject` varia ("Diagnóstico", "Leitura…", "Identificação…").
        logger.warning(`${logPrefix} ${subject} indisponível: a leitura do sistema só funciona no aplicativo desktop.`, {
          tag: "indisponivel",
        });
      } else {
        logger.success(`${logPrefix} ${subject}: dados lidos do sistema (${count} disponíveis).`);
      }
    } catch (err) {
      if (id !== requestId.current) return;
      logger.error(`${logPrefix} Falha ao coletar informações: ${String(err)}`);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [provider, logPrefix, subject, logger]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { snapshot, loading, refresh };
}
