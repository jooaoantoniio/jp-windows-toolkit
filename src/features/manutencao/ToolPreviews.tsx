import type { ComponentType } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { Notice } from "../../components/feature/Notice";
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

/* ---------- Ativar Windows ---------- */
function AtivacaoPreview() {
  return (
    <>
      <Notice variant="warn" title="Somente ativação oficial.">
        "HWID" aqui significa a licença digital oficial da Microsoft vinculada ao hardware. Scripts de ativação de
        terceiros, emuladores KMS e qualquer forma de bypass não são e não serão suportados.
      </Notice>

      <div className="grid-2">
        <Panel title="Estado da licença" icon="key" badge={<Badge kind="pending">Integração pendente</Badge>}>
          <dl className="kv">
            <dt>Edição</dt>
            <dd>
              <NotVerified />
            </dd>
            <dt>Ativação</dt>
            <dd>
              <NotVerified />
            </dd>
            <dt>Canal da licença</dt>
            <dd>
              <NotVerified />
            </dd>
            <dt>Chave de produto</dt>
            <dd className="text-dim">Nunca exibida</dd>
          </dl>
        </Panel>

        <Panel title="Caminhos oficiais" icon="checkCircle">
          <ol className="doc-steps">
            <li>Configurações &gt; Sistema &gt; Ativação.</li>
            <li>Solução de Problemas de Ativação (na mesma página), útil após troca de hardware.</li>
            <li>Entrar com a conta Microsoft vinculada à licença digital.</li>
            <li>Inserir uma chave de produto legítima pelo próprio Windows.</li>
          </ol>
        </Panel>
      </div>
    </>
  );
}

/* ---------- Buscar Drivers ---------- */
const DRIVER_CATEGORIES = [
  { id: "rede", label: "Rede", icon: "network" as const, note: "Instale primeiro: sem rede não há download." },
  { id: "video", label: "Vídeo", icon: "monitor" as const },
  { id: "audio", label: "Áudio", icon: "apps" as const },
];

const DRIVER_SOURCES: { title: string; detail: string; badge: "ok" | "neutral" | "warn"; tag: string }[] = [
  { title: "Windows Update", detail: "Drivers opcionais distribuídos pela Microsoft.", badge: "ok", tag: "Oficial" },
  { title: "Fabricante do computador", detail: "Site de suporte da marca (Dell, Lenovo, HP, Acer…), pelo modelo ou número de série.", badge: "ok", tag: "Oficial" },
  { title: "Fabricante do chip", detail: "Intel, AMD, NVIDIA, Realtek: quando o fabricante do PC não oferece versão atual.", badge: "neutral", tag: "Fabricante" },
  { title: "3DP Chip", detail: "Ferramenta de terceiros para identificar hardware. Uso opcional; o app não baixa nem instala.", badge: "warn", tag: "Terceiros" },
];

function DriversPreview() {
  return (
    <div className="grid-2">
      <Panel title="Dispositivos" icon="chip" badge={<Badge kind="pending">Integração pendente</Badge>}>
        <ul className="sys-rows">
          {DRIVER_CATEGORIES.map((c) => (
            <li key={c.id}>
              <Icon name={c.icon} size={15} />
              <span className="sys-rows__main">
                {c.label}
                {c.note && <span className="driver-note">{c.note}</span>}
              </span>
              <NotVerified />
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Fontes, por prioridade" icon="list">
        <ol className="source-list">
          {DRIVER_SOURCES.map((s, i) => (
            <li key={s.title}>
              <span className="source-list__num">{i + 1}</span>
              <div>
                <div className="source-list__title">
                  <strong>{s.title}</strong> <Badge kind={s.badge}>{s.tag}</Badge>
                </div>
                <div className="source-list__detail">{s.detail}</div>
              </div>
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  );
}

/** Prévia específica de cada ferramenta, pelo `id` do cartão. */
export const TOOL_PREVIEWS: Partial<Record<string, ComponentType>> = {
  anydesk: AnydeskPreview,
  ativacao: AtivacaoPreview,
  "buscar-drivers": DriversPreview,
};
