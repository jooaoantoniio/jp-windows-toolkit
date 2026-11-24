import { canOpenExternal, openExternalLink } from "../../launchers/externalLinks";
import type { LaunchResult } from "../../launchers/types";
import type { ValidationResult } from "../../lib/validation/types";
import { useLog } from "../../logging/LogProvider";
import { Icon } from "../common/Icon";
import { Badge } from "./Badge";
import { useCurrentFeature } from "./FeatureContext";
import { PendingAction } from "./PendingAction";

interface ExternalLinkActionsProps {
  url: string;
  /** Nome legível do link, usado nos logs. */
  name: string;
  validate: (url: string) => ValidationResult;
  /**
   * Identificador na lista fixa do backend (`open_official_link`). Habilita o
   * "Abrir" no desktop. Sem ele, o link continua bloqueado no desktop.
   */
  desktopLinkId?: string;
  /** Rótulo do botão de abrir (padrão: "Abrir"). */
  openLabel?: string;
  /** Chamado ao iniciar a abertura (para exibir o estado "abrindo"). */
  onOpenStart?: () => void;
  /** Chamado com o resultado da abertura (para exibir o estado da operação). */
  onOpenResult?: (result: LaunchResult) => void;
}

/** Botões "Copiar link" e "Abrir" para um link externo validado. */
export function ExternalLinkActions({
  url,
  name,
  validate,
  desktopLinkId,
  openLabel = "Abrir",
  onOpenStart,
  onOpenResult,
}: ExternalLinkActionsProps) {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;

  if (!validate(url).valid) return <Badge kind="warn">Endereço rejeitado</Badge>;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      logger.info(`${prefix} Link copiado: ${name}.`);
    } catch {
      logger.error(`${prefix} Não foi possível copiar o link.`);
    }
  };

  const open = async () => {
    onOpenStart?.();
    const result = await openExternalLink(url, validate, runtime, desktopLinkId);
    onOpenResult?.(result);
    if (result.ok) {
      const where = runtime === "tauri" ? "no navegador padrão" : "em nova aba";
      logger.info(`${prefix} Página oficial aberta ${where}: ${name}.`);
    } else if (result.code === "NOT_INTEGRATED") {
      logger.warning(`${prefix} "${name}" não foi aberto: ${result.message}`, { tag: "indisponivel" });
    } else {
      logger.error(`${prefix} "${name}" não foi aberto: ${result.message}`);
    }
  };

  return (
    <div className="link-actions">
      <button type="button" className="btn btn-ghost btn-sm" onClick={copy}>
        <Icon name="copy" size={13} />
        Copiar link
      </button>
      {canOpenExternal(runtime, desktopLinkId) ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void open()}>
          <Icon name="external" size={13} />
          {openLabel}
        </button>
      ) : (
        <PendingAction
          size="sm"
          icon="external"
          label={openLabel}
          reason="abertura de links no navegador do sistema ainda não integrada; use Copiar link."
        />
      )}
    </div>
  );
}
