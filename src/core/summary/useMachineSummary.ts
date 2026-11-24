import { useCallback, useEffect, useRef, useState } from "react";
import { readBitlocker } from "../services/bitlocker/api";
import { readDiskHealth } from "../services/health/api";
import { readLicense } from "../services/license/api";
import { defaultProviderId, PROVIDERS } from "../services/system/providers";
import type { SummarySources } from "./chips";

const LOADING: SummarySources = {
  snapshot: { status: "loading" },
  health: { status: "loading" },
  license: { status: "loading" },
  bitlocker: { status: "loading" },
};

/** Carrega as quatro leituras em paralelo e SEM bloquear a interface; cada uma atualiza o seu chip ao terminar. */
export function useMachineSummary() {
  const [sources, setSources] = useState<SummarySources>(LOADING);
  const run = useRef(0);

  const load = useCallback(() => {
    const id = ++run.current;
    setSources(LOADING);
    const put = <K extends keyof SummarySources>(key: K, value: SummarySources[K]) => {
      if (id === run.current) setSources((prev) => ({ ...prev, [key]: value }));
    };
    const fail = (e: unknown) => ({ status: "unavailable" as const, reason: String(e) });

    PROVIDERS[defaultProviderId()]
      .collect()
      .then((data) => put("snapshot", { status: "ok", data }))
      .catch((e) => put("snapshot", fail(e)));
    readDiskHealth()
      .then((r) => put("health", r.status === "ok" ? { status: "ok", data: r.report } : { status: "unavailable", reason: r.message }))
      .catch((e) => put("health", fail(e)));
    readLicense()
      .then((r) => put("license", r.status === "ok" ? { status: "ok", data: r.license } : { status: "unavailable", reason: r.message }))
      .catch((e) => put("license", fail(e)));
    readBitlocker()
      .then((r) => put("bitlocker", r.status === "ok" ? { status: "ok", data: r.report } : { status: "unavailable", reason: r.message }))
      .catch((e) => put("bitlocker", fail(e)));
  }, []);

  useEffect(() => {
    load();
    return () => {
      run.current++; // descarta respostas de uma montagem antiga
    };
  }, [load]);

  return { sources, reload: load };
}
