import { useState } from "react";
import { Icon, type IconName } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { useSessionState } from "../../../core/lib/sessionState";
import { cancelNetTool, runNetTool, testQuality, validTarget, type NetTool, type QualityReport, type ToolResult } from "../api";
import { DesktopOnly, ErrorNotice, useFeatureLog } from "../shared";
import { VERDICT } from "../view";

export const NET_KEY = "desempenho:rede-qualidade";

const TOOLS: { id: NetTool; label: string; icon: IconName; needsTarget: boolean; hint: string }[] = [
  { id: "ipconfig", label: "ipconfig /all", icon: "list", needsTarget: false, hint: "Adaptadores, IP, gateway, DNS, DHCP e endereço físico." },
  { id: "flushdns", label: "Limpar cache DNS", icon: "refresh", needsTarget: false, hint: "ipconfig /flushdns: só esvazia o cache; não muda o servidor DNS." },
  { id: "ping", label: "Ping", icon: "wifi", needsTarget: true, hint: "10 pacotes ao alvo." },
  { id: "tracert", label: "Tracert", icon: "network", needsTarget: true, hint: "Caminho até o alvo (até 20 saltos)." },
  { id: "pathping", label: "Pathping", icon: "network", needsTarget: true, hint: "Perda por salto. Leva alguns minutos." },
  { id: "nslookup", label: "nslookup", icon: "search", needsTarget: true, hint: "Resolve o nome pelo DNS configurado." },
  { id: "testnet", label: "Test-NetConnection", icon: "checkCircle", needsTarget: true, hint: "DNS, ping e porta 443 (HTTPS) do alvo." },
];

/** F7 — Rede: ferramentas individuais e teste de qualidade. Nada altera DNS, IP, gateway, proxy ou adaptadores. */
export function RedePage() {
  const { runtime } = useCurrentFeature();
  const desktop = runtime === "tauri";
  const log = useFeatureLog();
  const [target, setTarget] = useSessionState<string>("desempenho:rede-alvo", "www.google.com");
  const [running, setRunning] = useState<NetTool | "quality" | null>(null);
  const [output, setOutput] = useState<ToolResult | null>(null);
  const [quality, setQuality] = useSessionState<QualityReport | null>(NET_KEY, null);
  const [error, setError] = useState<string | null>(null);
  const targetOk = validTarget(target);

  const run = async (tool: (typeof TOOLS)[number]) => {
    setRunning(tool.id);
    setError(null);
    setOutput(null);
    log.info(`${tool.label}${tool.needsTarget ? ` ${target.trim()}` : ""} iniciado.`);
    const r = await runNetTool(tool.id, tool.needsTarget ? target.trim() : null);
    setRunning(null);
    if (r.status !== "ok") return setError(log.failure(tool.label, r));
    setOutput(r.value);
    const secs = (r.value.durationMs / 1000).toFixed(1);
    if (r.value.cancelled) log.warning(`${tool.label}: cancelado após ${secs} s.`);
    else if (r.value.ok) log.success(`${tool.label}: concluído em ${secs} s.`);
    else log.warning(`${tool.label}: terminou com falha (${secs} s). Veja a saída.`);
  };

  const runQuality = async () => {
    setRunning("quality");
    setError(null);
    log.info("Teste de qualidade iniciado (20 pings ao gateway e a 2 servidores da internet, e resolução DNS).");
    const r = await testQuality();
    setRunning(null);
    if (r.status !== "ok") return setError(log.failure("Teste de qualidade", r));
    setQuality(r.value);
    for (const q of r.value.results) log.info(`${q.label}: perda ${q.lossPercent.toFixed(0)}%, média ${q.avgMs ?? "—"} ms, variação ${q.jitterMs ?? "—"} ms — ${VERDICT[q.verdict].label}.`);
  };

  return (
    <div className="stack">
      <DesktopOnly />
      <Notice variant="safe" title="Somente diagnóstico.">
        Nenhuma ferramenta altera DNS, IP, gateway, proxy ou adaptadores. Cada uma roda só quando você clica.
      </Notice>

      <Panel
        title="Qualidade da conexão"
        icon="wifi"
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void runQuality()} disabled={!desktop || running !== null}>
            <Icon name="gauge" size={13} />
            {running === "quality" ? "Testando… (até 1 min)" : quality ? "Testar de novo" : "Testar conexão"}
          </button>
        }
      >
        {!quality ? (
          <p className="text-dim">Latência, perda de pacotes e variação (jitter) até o gateway e a internet, e o tempo de resolução DNS.</p>
        ) : (
          <div className="stack">
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Alvo</th>
                    <th>Recebidos</th>
                    <th>Perda</th>
                    <th>Mín / média / máx</th>
                    <th>Variação</th>
                    <th>Avaliação</th>
                  </tr>
                </thead>
                <tbody>
                  {quality.results.map((q) => (
                    <tr key={q.target}>
                      <td>
                        {q.label}
                        <div className="mono text-small text-dim">{q.target}</div>
                      </td>
                      <td>
                        {q.received}/{q.sent}
                      </td>
                      <td>{q.lossPercent.toFixed(0)}%</td>
                      <td>{q.avgMs === null ? "—" : `${q.minMs} / ${q.avgMs} / ${q.maxMs} ms`}</td>
                      <td>{q.jitterMs === null ? "—" : `${q.jitterMs} ms`}</td>
                      <td>
                        <Badge kind={VERDICT[q.verdict].kind}>{VERDICT[q.verdict].label}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="kv">
              {quality.dns.map((d) => (
                <div key={d.name} style={{ display: "contents" }}>
                  <dt>DNS {d.name}</dt>
                  <dd>{d.ok ? `${d.ms ?? "?"} ms — ${d.addresses.slice(0, 3).join(", ")}` : <Badge kind="error">Falhou</Badge>}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </Panel>

      <Panel title="Ferramentas" icon="terminal">
        <div className="stack">
          <div className="field">
            <label className="field__label" htmlFor="perf-target">
              Alvo (IP ou nome) para ping, tracert, pathping, nslookup e Test-NetConnection
            </label>
            <input id="perf-target" className="input" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="ex.: 8.8.8.8 ou www.google.com" spellCheck={false} />
            {!targetOk && target.trim() !== "" && <span className="field__hint">Alvo inválido: use um IPv4 (sem zeros à esquerda) ou um nome de host.</span>}
          </div>
          <div className="perf-tools">
            {TOOLS.map((t) => (
              <button key={t.id} type="button" className="btn btn-sm" title={t.hint} onClick={() => void run(t)} disabled={!desktop || running !== null || (t.needsTarget && !targetOk)}>
                <Icon name={t.icon} size={13} />
                {running === t.id ? `${t.label}…` : t.label}
              </button>
            ))}
            {running !== null && running !== "quality" && (
              <button type="button" className="btn btn-sm btn-danger" onClick={() => void cancelNetTool()}>
                <Icon name="close" size={13} />
                Cancelar
              </button>
            )}
          </div>
          <ErrorNotice message={error} />
          {output && (
            <>
              <div className="toolbar">
                <Badge kind={output.cancelled ? "neutral" : output.ok ? "ok" : "warn"}>{output.cancelled ? "Cancelado" : output.ok ? "Concluído" : "Com falha"}</Badge>
                <span className="text-small text-dim">
                  {TOOLS.find((t) => t.id === output.tool)?.label} {output.target ?? ""} — {(output.durationMs / 1000).toFixed(1)} s
                </span>
                <span className="toolbar__spacer" />
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => void navigator.clipboard.writeText(output.output)}>
                  <Icon name="copy" size={13} />
                  Copiar
                </button>
              </div>
              <pre className="perf-output">{output.output.trim() || "(sem saída)"}</pre>
            </>
          )}
        </div>
      </Panel>
    </div>
  );
}
