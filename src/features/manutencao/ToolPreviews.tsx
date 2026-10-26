import type { ComponentType } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { Panel } from "../../components/feature/Panel";

/** Linha "chave: não verificado" usada nas prévias de estado. */
function NotVerified() {
  return <Badge kind="pending">Não verificado</Badge>;
}

/* ---------- AnyDesk ---------- */
function AnydeskPreview() {
  return (
    <div className="grid-2">
      <Panel title="Estado do AnyDesk" icon="network" badge={<Badge kind="pending">Integração pendente</Badge>}>
        <dl className="kv">
          <dt>Instalado</dt>
          <dd>
            <NotVerified />
          </dd>
          <dt>Serviço</dt>
          <dd>
            <NotVerified />
          </dd>
          <dt>ID</dt>
          <dd>
            <NotVerified />
          </dd>
          <dt>Acesso não assistido</dt>
          <dd>
            <NotVerified />
          </dd>
        </dl>
      </Panel>

      <Panel title="Privacidade e acesso remoto" icon="shield">
        <ul className="doc-list">
          <li>
            <Icon name="check" size={14} />
            Nenhum campo de senha nesta tela; senhas nunca são exibidas nem registradas.
          </li>
          <li>
            <Icon name="check" size={14} />O console registra apenas o nome da ação, nunca valores.
          </li>
          <li>
            <Icon name="check" size={14} />
            Acesso não assistido exige autorização explícita do cliente no momento da configuração.
          </li>
        </ul>
      </Panel>
    </div>
  );
}

/** Prévia específica de cada ferramenta, pelo `id` do cartão. */
export const TOOL_PREVIEWS: Partial<Record<string, ComponentType>> = {
  anydesk: AnydeskPreview,
};
