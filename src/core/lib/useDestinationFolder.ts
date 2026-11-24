import { useCallback, useEffect, useState } from "react";
import { checkDestinationFolder, pickBackupFolder } from "../services/drivers/api";
import type { DestinationCheck } from "../services/drivers/types";
import { useLog } from "../logging/LogProvider";
import { useSessionState } from "./sessionState";

/**
 * Pasta de destino de uma tela (D6, D8): texto na sessão, seletor de pastas do Windows e conferência no backend
 * (existência, tipo, espaço livre e se está na unidade do Windows). Nada é gravado aqui.
 */
export function useDestinationFolder(sessionKey: string, desktop: boolean, logPrefix: string) {
  const logger = useLog();
  const [value, setValue] = useSessionState<string>(sessionKey, "");
  const [check, setCheck] = useState<DestinationCheck | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  // Confere a pasta 400 ms depois da última alteração do texto.
  useEffect(() => {
    if (!desktop || !value.trim()) {
      setCheck(null);
      setCheckError(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const r = await checkDestinationFolder(value);
      if (cancelled) return;
      if (r.status === "ok") {
        setCheck(r.check);
        setCheckError(null);
      } else {
        setCheck(null);
        setCheckError(r.message);
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [value, desktop]);

  const pick = useCallback(async () => {
    setPicking(true);
    try {
      const r = await pickBackupFolder();
      if (r.status === "selected") {
        setValue(r.path);
        logger.info(`${logPrefix} Pasta de destino escolhida: ${r.path}`);
      } else if (r.status === "error") logger.error(`${logPrefix} Seletor de pastas: ${r.message}`);
      else if (r.status === "unavailable") logger.warning(`${logPrefix} Seletor de pastas: ${r.message}`, { tag: "indisponivel" });
    } finally {
      setPicking(false);
    }
  }, [logger, logPrefix, setValue]);

  /** A pasta existe, é válida e o backend confirmou. */
  const valid = check?.status === "ok";
  return { value, setValue, check, checkError, picking, pick, valid };
}
