import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { RulesPanels } from "../../components/feature/RulesPanels";
import { APP_CATALOG } from "../../data/appCatalog";
import { UTILITY_KIND_LABELS, UTILITY_TOOLS, type UtilityToolSpec } from "../../data/utilityTools";
import type { AdminRequirement } from "../../operations/types";
import { ActionRow } from "../manutencao/ActionRow";
import { AppList } from "./AppList";
import { UTILITY_PREVIEWS } from "./UtilityPreviews";
import "../manutencao/manutencao.css";
import "./uteis.css";

const ADMIN_LABELS: Record<AdminRequirement, string> = { sim: "Sim (UAC do Windows)", nao: "Não", parcial: "Parcial" };

function strongestAdmin(spec: UtilityToolSpec): AdminRequirement {
  const levels = spec.actions.map((a) => a.requiresAdmin);
  if (levels.includes("sim")) return "sim";
  if (levels.includes("parcial")) return "parcial";
  return "nao";
}

/** Tela genérica da aba ÚTEIS; o conteúdo vem de data/utilityTools.ts e data/appCatalog.ts. */
export function AppDetailPage() {
  const { feature } = useCurrentFeature();
  const spec = UTILITY_TOOLS[feature.id];
  if (!spec) return <p className="text-dim">Especificação desta ferramenta não encontrada.</p>;
  return <AppDetail spec={spec} />;
}

function AppDetail({ spec }: { spec: UtilityToolSpec }) {
  const Preview = UTILITY_PREVIEWS[spec.id];
  const admin = strongestAdmin(spec);
  const singleApp = spec.apps.length === 1 ? APP_CATALOG[spec.apps[0]] : undefined;

  return (
    <div className="stack">
      <Notice variant="safe" title="Nada é baixado, instalado ou executado nesta versão.">
        Os links levam às páginas oficiais; as ações ficam bloqueadas até uma implementação autorizada.
      </Notice>

      {spec.warnings.map((w) => (
        <Notice key={w.title} variant={w.variant} title={w.title}>
          {w.body}
        </Notice>
      ))}

      <dl className="facts">
        <div>
          <dt>
            <Icon name="package" size={13} /> Tipo
          </dt>
          <dd>
            <Badge kind="neutral">{UTILITY_KIND_LABELS[spec.kind]}</Badge>
          </dd>
        </div>
        <div>
          <dt>
            <Icon name="info" size={13} /> Estado da função
          </dt>
          <dd>
            <Badge kind="pending">Somente interface</Badge>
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
        {singleApp && (
          <div>
            <dt>
              <Icon name="key" size={13} /> Licença
            </dt>
            <dd className="facts__note">{singleApp.license}</dd>
          </div>
        )}
      </dl>

      <div className="grid-2">
        <Panel title="Descrição" icon="info">
          <p className="prose" style={{ margin: 0 }}>
            {spec.description}
          </p>
        </Panel>

        <Panel title="Requisitos" icon="checkCircle">
          <ul className="doc-list">
            {spec.requirements.map((r) => (
              <li key={r}>
                <Icon name="check" size={14} />
                {r}
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      {spec.apps.length > 0 && <AppList appIds={spec.apps} selectable={spec.kind === "pacote"} />}
      {Preview && <Preview />}

      <RulesPanels rules={spec.safetyRules} never={spec.neverDoes} />

      <Panel title="Ações disponíveis" icon="rocket" badge={<Badge kind="pending">Bloqueadas</Badge>}>
        <ul className="action-list">
          {spec.actions.map((a) => (
            <ActionRow key={a.id} action={a} />
          ))}
        </ul>
      </Panel>
    </div>
  );
}
