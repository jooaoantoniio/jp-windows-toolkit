import { useState } from "react";
import { generateBatteryReport, openBatteryReport, type BatteryResult } from "../../battery/api";
import { buildBatterySummary, cyclesText, healthBand, mWhText } from "../../battery/view";
import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { DestinationField } from "../../components/feature/DestinationField";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import { RulesPanels } from "../../components/feature/RulesPanels";
import { UTILITY_TOOLS } from "../../data/utilityTools";
import { batteryHealth } from "../../lib/battery";
import { formatBytes, formatPercent } from "../../lib/format";
import { useDestinationFolder } from "../../lib/useDestinationFolder";
import { useSessionState } from "../../lib/sessionState";
import { useLog } from "../../logging/LogProvider";
import { copyReport } from "../../system/reportApi";
import "../sistema/sistema.css";
import "../manutencao/manutencao.css";
import "./uteis.css";

export function BateriaInfoPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const spec = UTILITY_TOOLS[feature.id];
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  const dest = useDestinationFolder("d6.destination", desktop, prefix);
  const [result, setResult] = useSessionState<BatteryResult | { status: "never" }>("d6.result", { status: "never" });
  const [busy, setBusy] = useState<null | "generate" | "open">(null);

  const report = result.status === "ok" ? result.report : null;

  const generate = async () => {
    setBusy("generate");
    try {
      const r = await generateBatteryReport(dest.value);
      setResult(r);
      if (r.status === "ok") logger.success(`${prefix} Relatório de bateria gerado: ${r.report.htmlPath}`, { operation: feature.id });
      else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
      else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
    } finally {
      setBusy(null);
    }
  };

  const open = async () => {
    setBusy("open");
    const r = await openBatteryReport();
    setBusy(null);
    if (r.status === "ok") logger.info(`${prefix} Relatório aberto: ${r.path}`, { operation: feature.id });
    else if (r.status === "error") logger.error(`${prefix} ${r.message}`, { operation: feature.id });
    else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
  };

  const copy = async () => {
    if (!report) return;
    const r = await copyReport(buildBatterySummary(report));
    if (r.ok) logger.success(`${prefix} Resumo da bateria copiado para a área de transferência.`, { operation: feature.id });
    else logger.error(`${prefix} ${r.message}`, { operation: feature.id });
  };

  return (
    <div className="stack">
      <Notice variant="safe" title="Somente leitura do sistema. Usa o relatório oficial de bateria do Windows.">
        O app executa o <span className="mono">powercfg /batteryreport</span> do próprio Windows e grava o relatório HTML só na pasta que você escolher. Nenhuma configuração de energia
        ou de bateria é alterada, e valores que o Windows não informa aparecem como "não informados" (nada é estimado).
      </Notice>

      <div className="grid-2">
        <Panel title="Destino do relatório" icon="folder">
          <div className="stack">
            <DestinationField
              value={dest.value}
              onChange={dest.setValue}
              label="Pasta para o relatório HTML"
              onPick={desktop ? () => void dest.pick() : undefined}
              picking={dest.picking}
              hint={desktop ? "A pasta é conferida pelo app antes de gerar o relatório." : undefined}
            />
            {dest.check?.status === "ok" && dest.check.freeBytes !== null && (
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
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void generate()} disabled={busy !== null || !dest.valid} aria-busy={busy === "generate"}>
                  <Icon name="battery" size={13} />
                  {busy === "generate" ? "Gerando…" : report ? "Gerar novamente" : "Gerar relatório de bateria"}
                </button>
              ) : (
                <PendingAction size="sm" icon="battery" label="Gerar relatório de bateria" reason="disponível apenas no aplicativo desktop." />
              )}
            </div>
          </div>
        </Panel>

        <Panel title="Como ler o resultado" icon="info">
          <ul className="doc-list">
            <li>
              <Icon name="check" size={14} />
              Saúde = capacidade total atual ÷ capacidade de projeto, as duas lidas do relatório do Windows.
            </li>
            <li>
              <Icon name="check" size={14} />
              Referência usada pelo app: 80% ou mais = boa; de 60% a 80% = desgaste moderado; abaixo de 60% = desgaste alto.
            </li>
            <li>
              <Icon name="check" size={14} />
              O Windows costuma informar 0 ciclos quando o fabricante não reporta: isso não significa bateria nova.
            </li>
            <li>
              <Icon name="check" size={14} />
              Desktops não têm bateria: o relatório não é gerado.
            </li>
          </ul>
        </Panel>
      </div>

      {result.status === "error" && (
        <Notice variant={result.code === "NO_BATTERY" ? "info" : "warn"} title={result.code === "NO_BATTERY" ? "Nenhuma bateria encontrada." : "Não foi possível gerar o relatório."}>
          {result.message}
        </Notice>
      )}
      {result.status === "unavailable" && (
        <Notice variant="info" title="Relatório indisponível.">
          {result.message}
        </Notice>
      )}

      {report && (
        <Panel
          title="Leituras do relatório"
          icon="battery"
          badge={<Badge kind="real">{report.batteries.length} bateria(s)</Badge>}
          actions={
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copy()}>
                <Icon name="file" size={13} />
                Copiar resumo
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void open()} disabled={busy !== null}>
                <Icon name="download" size={13} />
                {busy === "open" ? "Abrindo…" : "Abrir relatório HTML"}
              </button>
            </>
          }
        >
          <div className="stack">
            {report.batteries.map((b) => {
              const h = batteryHealth(b.designMWh, b.fullChargeMWh);
              const band = h ? healthBand(h.ratio) : null;
              return (
                <div key={b.id} className="stack">
                  {band && (
                    <Notice variant={band.kind === "ok" ? "safe" : "warn"} title={`${b.id}: saúde ${band.label.toLowerCase()} (${formatPercent(h!.ratio)})`}>
                      {band.advice}
                    </Notice>
                  )}
                  <dl className="kv">
                    <dt>Bateria</dt>
                    <dd>
                      {b.id}
                      {b.manufacturer ? ` · ${b.manufacturer}` : ""}
                      {b.chemistry ? ` · ${b.chemistry}` : ""}
                    </dd>
                    <dt>Capacidade de projeto</dt>
                    <dd>{mWhText(b.designMWh)}</dd>
                    <dt>Capacidade total atual</dt>
                    <dd>{mWhText(b.fullChargeMWh)}</dd>
                    <dt>Saúde</dt>
                    <dd>{h ? <Badge kind={band!.kind}>{formatPercent(h.ratio)} · {band!.label}</Badge> : <Badge kind="pending">Não calculada</Badge>}</dd>
                    <dt>Desgaste</dt>
                    <dd>{h ? formatPercent(h.wear) : <Badge kind="pending">Não calculado</Badge>}</dd>
                    <dt>Ciclos</dt>
                    <dd>{cyclesText(b.cycleCount)}</dd>
                  </dl>
                </div>
              );
            })}
            <p className="text-dim text-small" style={{ margin: 0 }}>
              Gerado em {new Date(report.readAtMs).toLocaleString("pt-BR")}. Relatório HTML: <span className="mono" style={{ overflowWrap: "anywhere" }}>{report.htmlPath}</span>
            </p>
          </div>
        </Panel>
      )}

      <RulesPanels rules={spec.safetyRules} never={spec.neverDoes} />
    </div>
  );
}
