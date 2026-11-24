import { useEffect, useState } from "react";
import { markChecklistDone } from "../../../core/checklist/store";
import { ConfirmDialog } from "../../../core/components/common/ConfirmDialog";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { DestinationField } from "../../../core/components/feature/DestinationField";
import { EmptyState } from "../../../core/components/feature/EmptyState";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { PendingAction } from "../../../core/components/feature/PendingAction";
import { RulesPanels } from "../../../core/components/feature/RulesPanels";
import { UTILITY_TOOLS } from "../../../core/catalog/utilityTools";
import { exportNetworkDrivers, listNetworkDrivers, openNetdriverFolder, type ExportResult, type ListResult } from "../netdriver/api";
import { formatBytes } from "../../../core/lib/format";
import { useDestinationFolder } from "../../../core/lib/useDestinationFolder";
import { useSessionState } from "../../../core/lib/sessionState";
import { useLog } from "../../../core/logging/LogProvider";
import "../../../core/styles/pages/sistema.css";
import "../../../core/styles/pages/manutencao.css";
import "../../../core/styles/pages/uteis.css";

const NA = <span className="text-dim">—</span>;
const formatDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR");

const REINSTALL_STEPS = [
  "Copie a pasta do backup para o computador formatado (por pendrive).",
  'Abra o Gerenciador de Dispositivos, clique com o botão direito no adaptador de rede sem driver e escolha "Atualizar driver" > "Procurar drivers no meu computador".',
  'Aponte para a pasta do backup e marque "Incluir subpastas". O Windows instala o driver sem precisar de internet.',
  "Com a rede funcionando, use o Windows Update ou a função C5 (Buscar Drivers) para os demais drivers.",
];

export function DriverRedeOffPanel() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const spec = UTILITY_TOOLS["driver-rede-off"];
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  const dest = useDestinationFolder("d8.destination", desktop, prefix);
  const [list, setList] = useSessionState<ListResult | { status: "never" }>("d8.list", { status: "never" });
  const [exported, setExported] = useSessionState<ExportResult | { status: "never" }>("d8.export", { status: "never" });
  const [busy, setBusy] = useState<null | "list" | "export" | "open">(null);
  const [confirm, setConfirm] = useState(false);

  const load = async () => {
    setBusy("list");
    try {
      const r = await listNetworkDrivers();
      setList(r);
      if (r.status === "ok") {
        const n = r.report.drivers.filter((d) => d.thirdParty).length;
        logger.success(`${prefix} ${r.report.drivers.length} pacote(s) de driver de rede lido(s); ${n} de terceiros (serão copiados).`, { operation: feature.id });
      } else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
    } finally {
      setBusy(null);
    }
  };

  // A leitura é rápida e somente leitura: roda ao abrir a tela (uma vez por sessão).
  useEffect(() => {
    if (desktop && list.status === "never") void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop]);

  const exportNow = async () => {
    setConfirm(false);
    setBusy("export");
    logger.info(`${prefix} Exportação do driver de rede iniciada (somente cópia).`, { operation: feature.id });
    try {
      const r = await exportNetworkDrivers(dest.value);
      setExported(r);
      if (r.status === "ok") {
        const ok = r.result.drivers.filter((d) => d.ok).length;
        logger.success(`${prefix} ${ok} de ${r.result.drivers.length} pacote(s) copiado(s) para ${r.result.folder}`, { operation: feature.id });
        if (ok === r.result.drivers.length) markChecklistDone("drivers");
      } else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
    } finally {
      setBusy(null);
    }
  };

  const openFolder = async () => {
    setBusy("open");
    const r = await openNetdriverFolder();
    setBusy(null);
    if (r.status === "ok") logger.info(`${prefix} Pasta do backup aberta: ${r.path}`, { operation: feature.id });
    else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
    else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
  };

  const report = list.status === "ok" ? list.report : null;
  const thirdParty = report?.drivers.filter((d) => d.thirdParty) ?? [];
  const done = exported.status === "ok" ? exported.result : null;
  const elevated = report?.elevated;
  const canExport = desktop && dest.valid && thirdParty.length > 0 && elevated !== false && busy === null;

  return (
    <div className="stack">
      <Notice variant="info" title="Faça este backup ANTES de formatar. É só uma cópia.">
        O app copia o driver dos adaptadores de rede (Ethernet e Wi-Fi) com o <span className="mono">pnputil /export-driver</span> do Windows, para uma subpasta nova do destino. Nenhum driver
        é removido, substituído ou instalado. Sem o driver de rede, o computador formatado pode ficar sem internet para baixar o resto.
      </Notice>

      <Panel
        title="Adaptadores de rede e drivers"
        icon="network"
        badge={report ? <Badge kind="real">{thirdParty.length} para copiar</Badge> : <Badge kind="pending">{busy === "list" ? "Lendo…" : "Não lido"}</Badge>}
        actions={
          desktop ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={busy !== null} aria-busy={busy === "list"}>
              <Icon name="refresh" size={13} />
              {busy === "list" ? "Lendo…" : report ? "Ler novamente" : "Identificar adaptadores"}
            </button>
          ) : (
            <PendingAction size="sm" icon="refresh" label="Identificar adaptadores" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          {list.status === "error" && (
            <Notice variant="warn" title="Não foi possível ler os adaptadores de rede.">
              {list.message}
            </Notice>
          )}
          {list.status === "unavailable" && (
            <Notice variant="info" title="Leitura indisponível.">
              {list.message}
            </Notice>
          )}
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Adaptador(es)</th>
                  <th>Driver</th>
                  <th>Pacote</th>
                  <th>Backup</th>
                </tr>
              </thead>
              <tbody>
                {!report || report.drivers.length === 0 ? (
                  <tr className="data-table__empty">
                    <td colSpan={4}>
                      <EmptyState icon="network" title={report ? "Nenhum adaptador de rede encontrado" : busy === "list" ? "Lendo os adaptadores…" : "Adaptadores não identificados"}>
                        {report ? "O Windows não listou adaptadores de rede físicos com driver." : desktop ? 'Clique em "Identificar adaptadores". A leitura não precisa de administrador.' : "A leitura funciona apenas no aplicativo desktop."}
                      </EmptyState>
                    </td>
                  </tr>
                ) : (
                  report.drivers.map((d) => (
                    <tr key={d.inf}>
                      <td>
                        <ul className="dev-ids">
                          {d.adapters.map((a) => (
                            <li key={a}>{a}</li>
                          ))}
                        </ul>
                      </td>
                      <td>
                        <div>{d.provider ?? NA}</div>
                        <div className="text-dim text-small mono">{[d.version, d.date ? formatDate(d.date) : null].filter(Boolean).join(" · ") || "—"}</div>
                      </td>
                      <td className="mono">{d.inf}</td>
                      <td>
                        {d.thirdParty ? (
                          <Badge kind="ok">Será copiado</Badge>
                        ) : (
                          <>
                            <Badge kind="neutral">Já vem no Windows</Badge>
                            <div className="text-dim text-small">Não precisa de backup.</div>
                          </>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {report && thirdParty.length === 0 && report.drivers.length > 0 && (
            <Notice variant="info" title="Nada a exportar.">
              Os adaptadores deste computador usam drivers que já vêm no Windows. O Windows recém-formatado deve reconhecê-los sozinho.
            </Notice>
          )}
          {report && elevated === false && thirdParty.length > 0 && (
            <Notice variant="warn" title="Abra o app como administrador para exportar.">
              A exportação de drivers exige administrador. A leitura acima funciona sem ele. Feche o app e abra-o com "Executar como administrador".
            </Notice>
          )}
        </div>
      </Panel>

      <div className="grid-2">
        <Panel title="Destino do backup" icon="usb">
          <div className="stack">
            <DestinationField
              value={dest.value}
              onChange={dest.setValue}
              label="Pasta no pendrive ou disco externo"
              onPick={desktop ? () => void dest.pick() : undefined}
              picking={dest.picking}
              hint={desktop ? "A pasta e o espaço livre são conferidos pelo app. O backup vai para uma subpasta nova." : undefined}
            />
            {dest.check?.status === "ok" && dest.check.onSystemDrive && (
              <Notice variant="warn" title="Este destino está na unidade do Windows.">
                Essa unidade vai ser formatada e o backup se perderia. Escolha um pendrive ou disco externo.
              </Notice>
            )}
            {dest.check?.status === "ok" && !dest.check.onSystemDrive && dest.check.freeBytes !== null && (
              <p className="text-dim text-small" style={{ margin: 0 }}>
                Pasta válida. Espaço livre: {formatBytes(dest.check.freeBytes)}.
              </p>
            )}
            {dest.check?.status === "invalid" && (
              <Notice variant="warn" title="Pasta de destino inválida.">
                {dest.check.detail}
              </Notice>
            )}
            {dest.checkError && (
              <Notice variant="warn" title="Não foi possível conferir a pasta.">
                {dest.checkError}
              </Notice>
            )}
            <div className="toolbar">
              <span className="toolbar__spacer" />
              {desktop ? (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setConfirm(true)} disabled={!canExport} aria-busy={busy === "export"}>
                  <Icon name="download" size={13} />
                  {busy === "export" ? "Copiando…" : "Exportar driver de rede"}
                </button>
              ) : (
                <PendingAction size="sm" icon="download" label="Exportar driver de rede" reason="disponível apenas no aplicativo desktop." />
              )}
            </div>
          </div>
        </Panel>

        <Panel title="Como reinstalar depois de formatar" icon="list">
          <ol className="source-list">
            {REINSTALL_STEPS.map((s, i) => (
              <li key={s}>
                <span className="source-list__num">{i + 1}</span>
                <div>
                  <div className="source-list__detail">{s}</div>
                </div>
              </li>
            ))}
          </ol>
        </Panel>
      </div>

      {exported.status === "error" && (
        <Notice
          variant="warn"
          title={exported.code === "ELEVATION_REQUIRED" ? "Abra o app como administrador." : exported.code === "NOTHING_TO_EXPORT" ? "Nada a exportar." : "Não foi possível exportar o driver de rede."}
        >
          {exported.message}
        </Notice>
      )}
      {exported.status === "unavailable" && (
        <Notice variant="info" title="Exportação indisponível.">
          {exported.message}
        </Notice>
      )}
      {done && (
        <Panel
          title="Resultado do backup"
          icon="checkCircle"
          badge={<Badge kind={done.drivers.every((d) => d.ok) ? "real" : "warn"}>{done.drivers.filter((d) => d.ok).length} de {done.drivers.length} copiado(s)</Badge>}
          actions={
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void openFolder()} disabled={busy !== null}>
              <Icon name="folder" size={13} />
              {busy === "open" ? "Abrindo…" : "Abrir pasta do backup"}
            </button>
          }
        >
          <div className="stack">
            <Notice variant={done.drivers.every((d) => d.ok) ? "safe" : "warn"} title={done.drivers.every((d) => d.ok) ? "Backup concluído e conferido." : "Backup concluído com falhas."}>
              {done.drivers.every((d) => d.ok) ? "Cada pacote foi copiado e a pasta contém os arquivos .inf." : "Algum pacote não foi copiado: veja a lista abaixo e tente de novo."} Tamanho total: {formatBytes(done.bytes)}.
            </Notice>
            <ul className="doc-list">
              {done.drivers.map((d) => (
                <li key={d.inf}>
                  <Icon name={d.ok ? "check" : "alert"} size={14} />
                  <span className="mono">{d.inf}</span>: {d.ok ? `copiado (${d.infFiles} arquivo(s) .inf)` : d.message}
                </li>
              ))}
            </ul>
            <p className="text-dim text-small" style={{ margin: 0 }}>
              Pasta: <span className="mono" style={{ overflowWrap: "anywhere" }}>{done.folder}</span>. O arquivo LEIAME.txt dentro dela explica a reinstalação.
            </p>
          </div>
        </Panel>
      )}

      <RulesPanels rules={spec.safetyRules} never={spec.neverDoes} />

      <ConfirmDialog
        open={confirm}
        icon="download"
        title="Exportar o driver de rede?"
        message={`Serão copiados ${thirdParty.length} pacote(s) de driver de rede (${thirdParty.map((d) => d.inf).join(", ")}) para uma subpasta nova em ${dest.value}. É só uma cópia: nada é removido ou instalado.`}
        confirmLabel="Exportar"
        onConfirm={() => void exportNow()}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}
