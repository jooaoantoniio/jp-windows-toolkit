import { useLog } from "../../logging/LogProvider";
import { Icon, type IconName } from "../common/Icon";
import { useCurrentFeature } from "./FeatureContext";

interface PendingActionProps {
  label: string;
  /** Por que ainda não está disponível (aparece no tooltip e no console). */
  reason: string;
  icon?: IconName;
  size?: "sm" | "md";
}

/**
 * Botão de uma ação futura. Fica visivelmente desativado, mas o clique é
 * registrado no console como INDISPONÍVEL; nenhuma ação é executada.
 */
export function PendingAction({ label, reason, icon, size = "md" }: PendingActionProps) {
  const logger = useLog();
  const { feature } = useCurrentFeature();

  const onClick = () =>
    logger.warning(`[${feature.code}] "${label}" indisponível: ${reason}`, { tag: "indisponivel" });

  return (
    <button
      type="button"
      className={`btn pending-action${size === "sm" ? " btn-sm" : ""}`}
      aria-disabled="true"
      title={`Indisponível nesta versão: ${reason}`}
      onClick={onClick}
    >
      {icon && <Icon name={icon} size={size === "sm" ? 13 : 15} />}
      {label}
      <Icon name="lock" size={12} className="pending-action__lock" />
    </button>
  );
}
