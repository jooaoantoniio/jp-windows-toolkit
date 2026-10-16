import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { RulesPanels } from "../../components/feature/RulesPanels";
import { MAINTENANCE_TOOL_SPECS, type MaintenanceToolSpec } from "../../data/maintenanceActions";
import { RISK_LABELS } from "../../data/sections";
import type { AdminRequirement } from "../../operations/types";
import type { Feature } from "../../types";
import { ActionRow } from "./ActionRow";
import { OperationStatePreview } from "./OperationStatePreview";
import { TOOL_PREVIEWS } from "./ToolPreviews";
import "./manutencao.css";

const ADMIN_LABELS: Record<AdminRequirement, string> = { sim: "Sim", nao: "Não", parcial: "Parcial" };

/** Requisito de administrador mais exigente entre as ações. */
function strongestAdmin(spec: MaintenanceToolSpec): AdminRequirement {
  const levels = spec.actions.map((a) => a.requiresAdmin);
  if (levels.includes("sim")) return "sim";
  if (levels.includes("parcial")) return "parcial";
  return "nao";
}

/** Tela genérica das ferramentas da aba MANUTENÇÃO; o conteúdo vem de data/maintenanceActions.ts. */
export function ToolDetailPage() {
  const { feature } = useCurrentFeature();
  const spec = MAINTENANCE_TOOL_SPECS[feature.id];
  if (!spec) return <p className="text-dim">Especificação desta ferramenta não encontrada.</p>;
  return <ToolDetail feature={feature} spec={spec} />;
}

function ToolDetail({ feature, spec }: { feature: Feature; spec: MaintenanceToolSpec }) {
  const Preview = TOOL_PREVIEWS[spec.id];
  const admin = strongestAdmin(spec);
  // A política mais restritiva entre as ações é a usada no exemplo de estados.
  const previewPolicy = spec.actions.some((a) => a.cancelPolicy === "unsafe")
    ? "unsafe"
    : spec.actions.some((a) => a.cancelPolicy === "between-steps")
      ? "between-steps"
      : "safe";

  return (
    <div className="stack">
      <Notice variant="safe" title="Nenhuma ação é executada nesta versão.">
        Sem comandos administrativos, instalações, limpezas ou alterações de configuração. Os botões de ação registram
        apenas que a função está indisponível.
      </Notice>

      <dl className="facts">
        <div>
          <dt>
            <Icon name="info" size={13} /> Estado da função
          </dt>
          <dd>
            <Badge kind="pending">Somente interface</Badge>
          </dd>
          <dd className="facts__note">{spec.functionState}</dd>
        </div>
        <div>
          <dt>
            <Icon name="alert" size={13} /> Impacto
          </dt>
          <dd>
            <Badge kind={feature.risk === "leitura" ? "ok" : feature.risk === "critico" ? "error" : "warn"}>
              {RISK_LABELS[feature.risk]}
            </Badge>
          </dd>
        </div>
        <div>
          <dt>
            <Icon name="shield" size={13} /> Administrador
          </dt>
          <dd>
            <Badge kind={admin === "nao" ? "neutral" : "warn"}>{ADMIN_LABELS[admin]}</Badge>
          </dd>
        </div>
        <div>
          <dt>
            <Icon name="list" size={13} /> Ações
          </dt>
          <dd>{spec.actions.length} previstas · 0 disponíveis</dd>
        </div>
      </dl>

      <div className="grid-2">
        <Panel title="Descrição" icon="info">
          <p className="prose" style={{ margin: 0 }}>
            {spec.objective}
          </p>
        </Panel>

        <Panel title="Pré-requisitos" icon="checkCircle">
          <ul className="doc-list">
            {spec.prerequisites.map((p) => (
              <li key={p}>
                <Icon name="check" size={14} />
                {p}
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      {Preview && <Preview />}

      <RulesPanels rules={spec.safetyRules} never={spec.neverDoes} />

      <Panel title="Ações disponíveis" icon="rocket" badge={<Badge kind="pending">Bloqueadas</Badge>}>
        <ul className="action-list">
          {spec.actions.map((a) => (
            <ActionRow key={a.id} action={a} />
          ))}
        </ul>
      </Panel>

      <OperationStatePreview cancelPolicy={previewPolicy} />
    </div>
  );
}
