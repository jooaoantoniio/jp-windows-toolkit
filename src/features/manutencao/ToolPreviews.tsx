import { useState, type ComponentType } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { EmptyState } from "../../components/feature/EmptyState";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { CLEANUP_CATEGORIES, PROTECTED_LOCATIONS, planOptimization } from "../../data/cleanupPlan";
import { orDash, formatBytes } from "../../lib/format";
import { SnapshotToolbar, SourceNotice } from "../sistema/SnapshotStatus";
import { useSnapshotPage } from "../sistema/useSnapshotPage";
import "../sistema/sistema.css";

/** Linha "chave: não verificado" usada nas prévias de estado. */
function NotVerified() {
  return <Badge kind="pending">Não verificado</Badge>;
}

/* ---------- Limpeza Turbo ---------- */
function LimpezaPreview() {
  const { snapshot, loading, refresh, demo, setDemo } = useSnapshotPage("Identificação das unidades");
  const [selected, setSelected] = useState<Set<string>>(() => new Set(CLEANUP_CATEGORIES.map((c) => c.id)));
  const disks = snapshot?.disks;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <>
      <Panel title="Unidades e otimização prevista" icon="disk">
        <div className="stack">
          <SourceNotice snapshot={snapshot} />
          <SnapshotToolbar
            snapshot={snapshot}
            loading={loading}
            demo={demo}
            onDemoChange={setDemo}
            onRefresh={refresh}
            showCount={false}
          />
          {disks?.status === "available" && disks.value.length > 0 ? (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Disco</th>
                    <th>Tipo</th>
                    <th>Tamanho</th>
                    <th>Otimização prevista</th>
                  </tr>
                </thead>
                <tbody>
                  {disks.value.map((d) => {
                    const plan = planOptimization(d.mediaType);
                    return (
                      <tr key={d.id}>
                        <td>
                          {orDash(d.model)} {demo && <Badge kind="example">Demo</Badge>}
                        </td>
                        <td>{d.mediaType}</td>
                        <td>{formatBytes(d.sizeBytes, 0)}</td>
                        <td>
                          <Badge kind={plan.kind === "none" ? "warn" : "ok"}>{plan.label}</Badge>{" "}
                          <span className="text-dim text-small">{plan.reason}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState icon="disk" title="Tipo das unidades não identificado">
              {disks?.status === "unavailable" ? disks.reason : "Aguardando leitura."} Sem o tipo identificado, nenhuma
              otimização será oferecida.
            </EmptyState>
          )}
        </div>
      </Panel>

      <div className="grid-2">
        <Panel title="Itens previstos para limpeza" icon="broom" badge={<Badge kind="pending">Tamanho não calculado</Badge>}>
          <ul className="cleanup-list">
            {CLEANUP_CATEGORIES.map((c) => (
              <li key={c.id}>
                <label className="cleanup-item">
                  <input type="checkbox" className="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                  <span className="cleanup-item__text">
                    <span className="cleanup-item__label">
                      {c.label} {c.requiresAdmin && <Badge kind="warn">Admin</Badge>}
                    </span>
                    <span className="cleanup-item__path mono">{c.location}</span>
                    {c.note && <span className="cleanup-item__note">{c.note}</span>}
                  </span>
                  <span className="cleanup-item__size">—</span>
                </label>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Nunca incluídos" icon="lock">
          <ul className="doc-list">
            {PROTECTED_LOCATIONS.map((p) => (
              <li key={p}>
                <Icon name="shield" size={14} />
                {p}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}

/* ---------- BitLocker ---------- */
function BitlockerPreview() {
  return (
    <Panel title="Status por volume (somente consulta)" icon="lock" badge={<Badge kind="pending">Integração pendente</Badge>}>
      <div className="stack">
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Volume</th>
                <th>Proteção</th>
                <th>Criptografia</th>
                <th>Método</th>
                <th>Tipos de protetor</th>
              </tr>
            </thead>
            <tbody>
              <tr className="data-table__empty">
                <td colSpan={5}>
                  <EmptyState icon="lock" title="Nenhum volume consultado">
                    A consulta do BitLocker ainda não foi implementada. Nenhum estado de criptografia foi lido.
                  </EmptyState>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-dim text-small" style={{ margin: 0 }}>
          A chave de recuperação nunca é exibida. Os protetores aparecem apenas pelo tipo (ex.: TPM, senha numérica).
        </p>
      </div>
    </Panel>
  );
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
  "limpeza-turbo": LimpezaPreview,
  bitlocker: BitlockerPreview,
  anydesk: AnydeskPreview,
  ativacao: AtivacaoPreview,
  "buscar-drivers": DriversPreview,
};
