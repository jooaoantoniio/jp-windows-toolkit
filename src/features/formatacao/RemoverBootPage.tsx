import { useState } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge, type BadgeKind } from "../../components/feature/Badge";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import { ConfirmDialog } from "../../components/common/ConfirmDialog";
import { readBootEntries, removeBootEntry, type RemoveOutcome } from "../../boot/api";
import { entryName, loadBootEntries, type BootReadState } from "../../boot/reader";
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
  { kind: "neutral", label: "Removível", detail: "Passou em todas as proteções: pode ser selecionada. A remoção faz antes uma cópia de segurança do BCD." },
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
  // Remoção: entrada escolhida, confirmação de revisão, diálogo e resultado.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [outcome, setOutcome] = useState<RemoveOutcome | null>(null);

  const remove = async () => {
    if (!selectedId) return;
    setConfirm(false);
    setRemoving(true);
    logger.warning(`${prefix} Remoção de entrada do BCD solicitada (cópia de segurança antes de apagar).`, { operation: feature.id });
    try {
      const r = await removeBootEntry(selectedId);
      setOutcome(r);
      if (r.status === "ok") logger.success(`${prefix} Entrada "${r.result.description}" removida. Cópia de segurança do BCD: ${r.result.backupPath}`, { operation: feature.id });
      else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
      // A lista muda: recarrega e limpa a seleção.
      setSelectedId(null);
      setReviewed(false);
      setRead(await loadBootEntries(readBootEntries, logger, prefix));
    } finally {
      setRemoving(false);
    }
  };

  const load = async () => {
    setLoading(true);
    try {
      setRead(await loadBootEntries(readBootEntries, logger, prefix));
    } finally {
      setLoading(false);
    }
  };

  const report = read.status === "ok" ? read.report : null;
  // A entrada selecionada só vale se ainda está na lista e continua "removível" (o backend repete essa conferência).
  const selected = report?.status === "ok" ? (report.entries.find((e) => e.id === selectedId && e.removable) ?? null) : null;
  const canRemoveSelected = desktop && selected !== null && reviewed && report?.elevated !== false && !removing && !loading;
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
      <Notice variant="warn" title="Mexer no BCD pode impedir o Windows de iniciar.">
        "Carregar lista" apenas consulta o BCD. A remoção só vale para entradas que passaram em todas as proteções (nunca a em uso,
        a padrão, a de recuperação, a de hibernação ou as do firmware), refaz essas proteções na hora, exige administrador e faz
        antes uma cópia de segurança de todo o BCD. A partição EFI e a UEFI não são modificadas.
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
          <BootEntriesTable
            report={report}
            selection={desktop && report?.status === "ok" ? { selectedId, onSelect: (id) => { setSelectedId(id); setReviewed(false); }, disabled: removing || loading } : undefined}
          />
          {report?.status === "ok" && report.hiddenObjects > 0 && (
            <p className="text-dim text-small" style={{ margin: 0 }}>
              {report.hiddenObjects} objeto(s) de configuração do BCD (configurações herdadas e dispositivos) não são
              entradas de menu e não são listados.
            </p>
          )}
          {selected && (
            <Notice variant="warn" title={`Entrada selecionada: ${entryName(selected)}`}>
              <span className="mono">{selected.id}</span>
              {selected.path ? ` · ${selected.path}` : ""}. Revise se é mesmo uma entrada que sobrou (por exemplo, um Windows antigo que não existe mais).
              <label className="check-label" style={{ display: "flex", marginTop: 8 }}>
                <input type="checkbox" className="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} disabled={removing} />
                Revisei a entrada e entendo que ela será removida do BCD (a cópia de segurança é feita antes).
              </label>
            </Notice>
          )}
          {report?.status === "ok" && report.elevated === false && (
            <Notice variant="warn" title="Abra o app como administrador para remover.">
              A remoção exige administrador. A leitura da lista também precisa dele.
            </Notice>
          )}
          <div className="toolbar">
            <span className="text-dim text-small">
              {selected ? "Pronta para remover depois da sua confirmação." : "Selecione uma entrada \"Removível\" na tabela para habilitar a remoção."}
            </span>
            <span className="toolbar__spacer" />
            {desktop ? (
              <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirm(true)} disabled={!canRemoveSelected} aria-busy={removing}>
                <Icon name="trash" size={13} />
                {removing ? "Removendo…" : "Remover entrada selecionada"}
              </button>
            ) : (
              <PendingAction label="Remover entrada" icon="trash" reason="disponível apenas no aplicativo desktop." />
            )}
          </div>
          {outcome?.status === "error" && (
            <Notice variant="warn" title={outcome.code === "PROTECTED" ? "Remoção recusada pelas proteções." : outcome.code === "ELEVATION_REQUIRED" ? "Abra o app como administrador." : "A entrada não foi removida."}>
              {outcome.message}
            </Notice>
          )}
          {outcome?.status === "ok" && (
            <Notice variant={outcome.result.warning ? "warn" : "safe"} title={`Entrada "${outcome.result.description}" removida.`}>
              Restam {outcome.result.remainingEntries} entrada(s) no BCD. Cópia de segurança de todo o BCD antes da remoção:{" "}
              <span className="mono" style={{ overflowWrap: "anywhere" }}>{outcome.result.backupPath}</span>.
              {outcome.result.warning && <> Aviso: {outcome.result.warning}</>}
              <br />
              Para desfazer, abra um Prompt de Comando como administrador e use <span className="mono">bcdedit /import "caminho da cópia"</span>.
            </Notice>
          )}
        </div>
      </Panel>

      <ConfirmDialog
        open={confirm}
        danger
        icon="trash"
        title="Remover esta entrada do BCD?"
        message={`Será removida a entrada "${selected ? entryName(selected) : ""}" (${selectedId ?? ""}). O app faz antes uma cópia de segurança de todo o BCD e só apaga se ela for criada. Mexer no BCD pode impedir o Windows de iniciar: tenha uma mídia de recuperação à mão.`}
        confirmLabel="Remover entrada"
        onConfirm={() => void remove()}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}
