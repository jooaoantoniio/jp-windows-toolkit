import { Icon } from "../common/Icon";
import { Panel } from "./Panel";

interface RulesPanelsProps {
  /** Regras de segurança que a implementação deve cumprir. */
  rules: string[];
  /** O que a ferramenta nunca faz, por definição. */
  never: string[];
}

/** Par de painéis "Regras de segurança" e "Esta ferramenta nunca". */
export function RulesPanels({ rules, never }: RulesPanelsProps) {
  return (
    <div className="grid-2">
      <Panel title="Regras de segurança" icon="shield" collapsible>
        <ul className="doc-list">
          {rules.map((r) => (
            <li key={r}>
              <Icon name="shield" size={14} />
              {r}
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Esta ferramenta nunca" icon="xCircle" collapsible>
        <ul className="doc-list is-never">
          {never.map((n) => (
            <li key={n}>
              <Icon name="xCircle" size={14} />
              {n}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
