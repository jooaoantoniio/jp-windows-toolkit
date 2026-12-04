/** F — peças comuns às telas do módulo Desempenho. */
import { Notice } from "../../core/components/feature/Notice";
import { useCurrentFeature } from "../../core/components/feature/FeatureContext";
import { useLog } from "../../core/logging/LogProvider";
import { privilegeState } from "../../core/summary/privilege";
import { useSummary } from "../../core/summary/SummaryContext";
import type { ApiResult } from "./api";
import { usageTone } from "./view";
import "./desempenho.css";

/** Quantidade de programas ativos na inicialização (painel lateral), atualizada pela tela F5. */
export const STARTUP_COUNT_KEY = "desempenho:startup-count";

/** Elevação do app (lida pelo resumo do sistema): "admin" | "user" | "checking" | "unknown". */
export function usePrivilege() {
  const summary = useSummary();
  return summary ? privilegeState(summary.sources.snapshot) : "unknown";
}

/** Aviso quando o app não está como administrador; `what` diz o que fica limitado. */
export function AdminNotice({ what }: { what: string }) {
  const p = usePrivilege();
  if (p !== "user") return null;
  return (
    <Notice variant="warn" title="O app não está aberto como administrador.">
      {what} Feche e abra de novo com "Executar como administrador".
    </Notice>
  );
}

export function DesktopOnly() {
  const { runtime } = useCurrentFeature();
  if (runtime === "tauri") return null;
  return (
    <Notice variant="info" title="Disponível apenas no aplicativo desktop.">
      No navegador nada é lido nem alterado neste computador.
    </Notice>
  );
}

export function Bar({ value, tone }: { value: number | null; tone?: "ok" | "warn" | "error" }) {
  const t = tone ?? usageTone(value);
  return (
    <div className={`perf-bar${t === "ok" ? "" : ` is-${t}`}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? undefined}>
      <span style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} />
    </div>
  );
}

/** Prefixo e operação dos logs da tela atual, e um registro do resultado de uma chamada. */
export function useFeatureLog() {
  const { feature } = useCurrentFeature();
  const logger = useLog();
  const prefix = `[${feature.code}]`;
  const op = { operation: feature.id };
  return {
    prefix,
    info: (m: string) => logger.info(`${prefix} ${m}`, op),
    success: (m: string) => logger.success(`${prefix} ${m}`, op),
    warning: (m: string) => logger.warning(`${prefix} ${m}`, op),
    error: (m: string) => logger.error(`${prefix} ${m}`, op),
    /** Registra a falha de uma chamada (erro ou indisponível) e devolve a mensagem. */
    failure: (what: string, r: Exclude<ApiResult<unknown>, { status: "ok" }>) => {
      const msg = `${what}: ${r.message}`;
      if (r.status === "unavailable") logger.warning(`${prefix} ${msg}`, { ...op, tag: "indisponivel" });
      else logger.error(`${prefix} ${msg}`, op);
      return msg;
    },
  };
}

export function ErrorNotice({ message, title = "Não foi possível concluir." }: { message: string | null; title?: string }) {
  if (!message) return null;
  return (
    <Notice variant="warn" title={title}>
      {message}
    </Notice>
  );
}
