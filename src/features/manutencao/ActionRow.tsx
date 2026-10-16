import { useMemo } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge, type BadgeKind } from "../../components/feature/Badge";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import type { ActionKind, ToolAction } from "../../data/maintenanceActions";
import type { AdminRequirement, OperationDefinition } from "../../operations/types";
import { useOperation } from "../../operations/useOperation";
import { STATUS_META } from "./OperationView";

const KIND_META: Record<ActionKind, { label: string; badge: BadgeKind }> = {
  consulta: { label: "Consulta", badge: "ok" },
  alteracao: { label: "Alteração", badge: "warn" },
  instalacao: { label: "Instalação", badge: "error" },
};

const ADMIN_LABEL: Record<AdminRequirement, string | null> = {
  sim: "Administrador",
  parcial: "Admin. parcial",
  nao: null,
};

/**
 * Uma ação da ferramenta. Usa a mesma arquitetura de operações (`useOperation`).
 * Sem implementação autorizada, "Executar" apenas registra INDISPONÍVEL.
 */
export function ActionRow({ action }: { action: ToolAction }) {
  const { feature } = useCurrentFeature();
  const definition = useMemo<OperationDefinition>(
    () => ({
      id: `${feature.id}:${action.id}`,
      code: feature.code,
      title: action.label,
      requiresAdmin: action.requiresAdmin,
      cancelPolicy: action.cancelPolicy,
    }),
    [feature, action],
  );
  const op = useOperation(definition);
  const kind = KIND_META[action.kind];
  const admin = ADMIN_LABEL[action.requiresAdmin];

  return (
    <li className={`action-row kind-${action.kind}`}>
      <div className="action-row__main">
        <div className="action-row__title">
          <strong>{action.label}</strong>
          <Badge kind={kind.badge}>{kind.label}</Badge>
          {admin && <Badge kind="warn">{admin}</Badge>}
          {action.requiresConfirmation && <Badge kind="neutral">Confirmação</Badge>}
          {action.requiresExplicitAuthorization && <Badge kind="error">Autorização explícita</Badge>}
        </div>
        <p className="action-row__desc">{action.description}</p>
      </div>

      <div className="action-row__side">
        <Badge kind={op.available ? STATUS_META[op.state.status].kind : "pending"}>
          {op.available ? STATUS_META[op.state.status].label : "Indisponível"}
        </Badge>
        <button
          type="button"
          className="btn btn-sm pending-action"
          aria-disabled="true"
          title="Desabilitado: sem implementação real autorizada."
          onClick={op.start}
        >
          <Icon name="rocket" size={13} />
          Executar
          <Icon name="lock" size={12} className="pending-action__lock" />
        </button>
      </div>
    </li>
  );
}
