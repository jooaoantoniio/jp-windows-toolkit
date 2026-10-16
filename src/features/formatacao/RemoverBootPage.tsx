import { useState } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge, type BadgeKind } from "../../components/feature/Badge";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import { readBootEntries } from "../../boot/api";
import { loadBootEntries, type BootReadState } from "../../boot/reader";
import { useSessionState } from "../../lib/sessionState";
import { useLog } from "../../logging/LogProvider";
import { BootEntriesTable } from "./BootEntriesTable";
import "./formatacao.css";

const LEGEND: { kind: BadgeKind; label: string; detail: string }[] = [
  { kind: "ok", label: "Em uso", detail: "Entrada desta inicialização, confirmada pelo identificador informado pelo Windows." },
  { kind: "neutral", label: "Padrão", detail: "Entrada iniciada automaticamente pelo Gerenciador de Inicialização." },
  { kind: "neutral", label: "Menu nº", detail: "Posição no menu do Gerenciador de Inicialização do Windows." },
  { kind: "warn", label: "UEFI", detail: "Entrada mantida pelo firmware (NVRAM). Alterá-la afeta a UEFI do computador." },
  { kind: "ok", label: "Recuperação (WinRE)", detail: "Ambiente de Recuperação do Windows: protegido, mesmo fora dos menus." },
  { kind: "ok", label: "Hibernação", detail: "Retomada da hibernação do Windows: protegida, mesmo fora dos menus." },
  { kind: "pending", label: "Fora dos menus", detail: "Existe no BCD, mas não aparece em nenhum menu (não significa que sobrou)." },
  { kind: "error", label: "Protegida", detail: "Remoção bloqueada; os motivos aparecem na própria linha. Na dúvida, a entrada é protegida." },
  { kind: "neutral", label: "Removível (desabilitado)", detail: "Passou em todas as proteções. A remoção ainda não está disponível." },
  { kind: "pending", label: "Possivelmente órfã", detail: "Não avaliada nesta versão: exige interpretar o disco/partição de cada entrada." },
];

export function RemoverBootPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  // A última leitura fica na sessão; nada é lido automaticamente ao abrir a tela.
  const [read, setRead] = useSessionState<BootReadState>("a3.read", { status: "never" });
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setRead(await loadBootEntries(readBootEntries, logger, prefix));
    } finally {
      setLoading(false);
    }
  };

  const report = read.status === "ok" ? read.report : null;
  const badge =
    report === null ? (
      <Badge kind="pending">Não lido</Badge>
    ) : report.status === "ok" ? (
      <Badge kind="real">{report.entries.length} entrada(s) lida(s)</Badge>
    ) : report.status === "needsAdmin" ? (
      <Badge kind="warn">Requer administrador</Badge>
    ) : (
      <Badge kind="error">Não lido</Badge>
    );

  return (
    <div className="stack">
      <Notice variant="safe" title="Tela somente leitura.">
        "Carregar lista" apenas consulta o BCD: nenhuma entrada é removida ou editada, e o carregador de inicialização, a
        partição EFI e a UEFI não são modificados.
      </Notice>

      <div className="grid-2">
        <Panel title="Entradas de inicialização" icon="info">
          <div className="prose">
            <p>
              O <strong>Gerenciador de Inicialização do Windows</strong> lê a lista de sistemas disponíveis no{" "}
              <strong>BCD</strong> (Boot Configuration Data). Cada sistema instalado, ou disco virtual configurado para
              boot, aparece como uma entrada no menu de inicialização.
            </p>
            <p>
              Entradas <strong>órfãs</strong> costumam sobrar após reinstalações, dual-boot removido, boot por VHD ou
              ferramentas de mídia virtual. Elas apontam para locais que já não existem.
            </p>
            <p>
              Em computadores UEFI, o firmware também mantém suas próprias entradas (NVRAM), separadas do BCD. Ler o BCD
              exige executar o app como administrador.
            </p>
          </div>
        </Panel>

        <Panel title="Legenda do diagnóstico" icon="list">
          <ul className="legend-list">
            {LEGEND.map((item) => (
              <li key={item.label}>
                <Badge kind={item.kind}>{item.label}</Badge>
                <span>{item.detail}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel
        title="Diagnóstico (somente leitura)"
        icon="search"
        badge={badge}
        actions={
          desktop ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={loading} aria-busy={loading}>
              <Icon name="search" size={13} />
              {loading ? "Lendo…" : report ? "Recarregar lista" : "Carregar lista"}
            </button>
          ) : (
            <PendingAction size="sm" icon="search" label="Carregar lista" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          {report && (
            <dl className="kv">
              <dt>Firmware</dt>
              <dd>{report.firmware ?? <span className="boot-na">Não identificado</span>}</dd>
              <dt>Entrada atual</dt>
              <dd>
                {report.currentId ? <span className="mono">{report.currentId}</span> : <span className="boot-na">Não informada pelo Windows</span>}
                {report.status === "ok" && report.currentId && !report.currentFound && " (não encontrada no BCD lido)"}
              </dd>
              {report.status === "ok" && (
                <>
                  <dt>Tempo do menu</dt>
                  <dd>{report.timeoutSeconds !== null ? `${report.timeoutSeconds} s` : <span className="boot-na">Não informado</span>}</dd>
                </>
              )}
              <dt>Lido em</dt>
              <dd>
                {new Date(report.readAtMs).toLocaleString("pt-BR")} ·{" "}
                {report.elevated === null ? "privilégios não identificados" : report.elevated ? "app como administrador" : "app sem privilégios de administrador"}
              </dd>
            </dl>
          )}
          {report?.status === "needsAdmin" && (
            <Notice variant="warn" title="Requer administrador.">
              {report.detail}
            </Notice>
          )}
          {read.status === "error" && (
            <Notice variant="warn" title="Não foi possível carregar a lista.">
              {read.message}
            </Notice>
          )}
          <BootEntriesTable report={report} />
          {report?.status === "ok" && report.hiddenObjects > 0 && (
            <p className="text-dim text-small" style={{ margin: 0 }}>
              {report.hiddenObjects} objeto(s) de configuração do BCD (configurações herdadas e dispositivos) não são
              entradas de menu e não são listados.
            </p>
          )}
          <div className="toolbar">
            <span className="text-dim text-small">A remoção de entradas não está disponível nesta etapa.</span>
            <span className="toolbar__spacer" />
            <PendingAction label="Remover entrada" icon="trash" reason="remoção de entradas BCD não implementada nesta etapa (somente leitura)." />
          </div>
        </div>
      </Panel>

      <Notice variant="info" title="Remoção de entradas não faz parte desta etapa.">
        Quando implementada, exigirá cópia de segurança do BCD, revisão da entrada selecionada e confirmação explícita.
      </Notice>
    </div>
  );
}
