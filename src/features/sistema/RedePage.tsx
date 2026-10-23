import { useEffect, useState } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge, type BadgeKind } from "../../components/feature/Badge";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import { useSessionState } from "../../lib/sessionState";
import { useLog } from "../../logging/LogProvider";
import { listAdapters, runConnectivityTest } from "../../netdiag/api";
import type { AdapterDetail } from "../../netdiag/types";
import {
  buildNetworkReport,
  diagnoseAdapters,
  diagnoseTest,
  formatSpeed,
  GROUP_LABEL,
  groupAdapters,
  isApipa,
  KIND_LABEL,
  loadAdapters,
  loadTest,
  networkFileName,
  TEST_DISCLOSURE,
  type AdapterReadState,
  type Level,
  type TestState,
} from "../../netdiag/view";
import { copyReport, saveReport } from "../../system/reportApi";
import "./sistema.css";

const NA = <span className="text-dim">—</span>;
const LEVEL_NOTICE: Record<Level, "safe" | "info" | "warn"> = { ok: "safe", info: "info", warn: "warn", error: "warn" };
const LEVEL_BADGE: Record<Level, { label: string; kind: BadgeKind }> = {
  ok: { label: "OK", kind: "ok" },
  info: { label: "Configurada", kind: "neutral" },
  warn: { label: "Atenção", kind: "warn" },
  error: { label: "Problema", kind: "error" },
};

export function RedePage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  const [read, setRead] = useSessionState<AdapterReadState>("b5.read", { status: "never" });
  const [test, setTest] = useSessionState<TestState>("b5.test", { status: "never" });
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  const report = read.status === "ok" ? read.report : null;
  const testReport = test.status === "ok" ? test.report : null;

  const refresh = async () => {
    setLoading(true);
    try {
      setRead(await loadAdapters(listAdapters, logger, prefix));
    } finally {
      setLoading(false);
    }
  };

  // A leitura dos adaptadores é rápida e somente leitura: roda ao abrir a tela (uma vez por sessão).
  useEffect(() => {
    if (desktop && read.status === "never") void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop]);

  const runTest = async () => {
    setTesting(true);
    try {
      setTest(await loadTest(runConnectivityTest, report?.adapters ?? [], logger, prefix));
    } finally {
      setTesting(false);
    }
  };

  const textOf = () => (report ? buildNetworkReport(report, testReport) : "");

  const copy = async () => {
    const r = await copyReport(textOf());
    if (r.ok) logger.success(`${prefix} Resumo da rede copiado para a área de transferência.`, { operation: feature.id });
    else logger.error(`${prefix} ${r.message}`, { operation: feature.id });
  };

  const save = async () => {
    if (!report) return;
    setSaving(true);
    const r = await saveReport(textOf(), networkFileName(report));
    setSaving(false);
    if (r.status === "saved") logger.success(`${prefix} Resumo da rede salvo em: ${r.path}`, { operation: feature.id });
    else if (r.status === "cancelled") logger.info(`${prefix} Salvamento cancelado.`, { operation: feature.id });
    else if (r.status === "error") logger.error(`${prefix} Não foi possível salvar o resumo: ${r.message}`, { operation: feature.id });
    else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
  };

  const groups = report ? groupAdapters(report.adapters) : null;
  const diagnosis = report ? (testReport ? diagnoseTest(report.adapters, testReport) : diagnoseAdapters(report.adapters)) : null;

  return (
    <div className="stack">
      <Notice variant="safe" title="Nenhuma configuração de rede é alterada.">
        A lista de adaptadores é somente leitura (sem administrador; o endereço MAC não é lido). O teste de
        conectividade só roda quando você clicar em "Executar teste" e usa alvos fixos escolhidos pelo app.
      </Notice>

      <Panel
        title="Adaptadores de rede"
        icon="network"
        badge={diagnosis ? <Badge kind={LEVEL_BADGE[diagnosis.level].kind}>{LEVEL_BADGE[diagnosis.level].label}</Badge> : <Badge kind="pending">{loading ? "Lendo…" : "Não lido"}</Badge>}
        actions={
          desktop ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refresh()} disabled={loading} aria-busy={loading}>
              <Icon name="refresh" size={13} />
              {loading ? "Lendo…" : report ? "Atualizar" : "Ler adaptadores"}
            </button>
          ) : (
            <PendingAction size="sm" icon="refresh" label="Ler adaptadores" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          {read.status === "error" && (
            <Notice variant="warn" title="Não foi possível ler os adaptadores de rede.">
              {read.message}
            </Notice>
          )}
          {read.status === "unavailable" && (
            <Notice variant="info" title="Leitura indisponível.">
              {read.message}
            </Notice>
          )}
          {read.status === "never" && !loading && (
            <p className="text-dim text-small" style={{ margin: 0 }}>
              {desktop ? 'Clique em "Ler adaptadores" para consultar a rede deste computador.' : "A leitura funciona apenas no aplicativo desktop."}
            </p>
          )}

          {report && diagnosis && groups && (
            <>
              <Notice variant={LEVEL_NOTICE[diagnosis.level]} title={diagnosis.title}>
                {diagnosis.detail}
              </Notice>
              {groups.main.length === 0 ? (
                <span className="sys-card__muted">Nenhum adaptador Ethernet ou Wi-Fi encontrado.</span>
              ) : (
                <div className="stack">
                  {groups.main.map((a) => (
                    <AdapterCard key={a.name} a={a} />
                  ))}
                </div>
              )}
              {groups.other.length > 0 && (
                <details className="sys-more">
                  <summary>Virtuais e outros ({groups.other.length})</summary>
                  <div className="stack">
                    {groups.other.map((a) => (
                      <AdapterCard key={a.name} a={a} />
                    ))}
                  </div>
                </details>
              )}
              <p className="text-dim text-small" style={{ margin: 0 }}>
                Lido em {new Date(report.readAtMs).toLocaleString("pt-BR")}.
              </p>
            </>
          )}
        </div>
      </Panel>

      <Panel
        title="Teste de conectividade"
        icon="gauge"
        badge={testReport ? <Badge kind={LEVEL_BADGE[diagnoseTest(report?.adapters ?? [], testReport).level].kind}>{LEVEL_BADGE[diagnoseTest(report?.adapters ?? [], testReport).level].label}</Badge> : <Badge kind="pending">Não executado</Badge>}
        actions={
          desktop ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void runTest()} disabled={testing || !report} aria-busy={testing}>
              <Icon name="refresh" size={13} />
              {testing ? "Testando…" : testReport ? "Testar novamente" : "Executar teste"}
            </button>
          ) : (
            <PendingAction size="sm" icon="refresh" label="Executar teste" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          <div>
            <p className="text-small" style={{ margin: "0 0 4px" }}>
              Ao executar, o app vai contatar somente:
            </p>
            <ul className="legend-list">
              {TEST_DISCLOSURE.map((t) => (
                <li key={t}>
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>

          {test.status === "error" && (
            <Notice variant="warn" title="Não foi possível executar o teste.">
              {test.message}
            </Notice>
          )}

          {testReport && (
            <>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Teste</th>
                      <th>Alvo</th>
                      <th>Resultado</th>
                      <th>Tempo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {testReport.results.map((t) => (
                      <tr key={`${t.group}|${t.target}|${t.method}`}>
                        <td>
                          {t.label}
                          <div className="text-dim text-small">{GROUP_LABEL[t.group]}</div>
                        </td>
                        <td className="mono">{t.target}</td>
                        <td>
                          {t.ok ? <Badge kind="ok">{t.received < t.sent ? `OK (${t.received}/${t.sent})` : "OK"}</Badge> : <Badge kind="error">Falhou</Badge>}
                          {t.detail && <div className="text-dim text-small">{t.detail}</div>}
                        </td>
                        <td>{t.latencyMs !== null ? `${t.latencyMs} ms` : NA}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-dim text-small" style={{ margin: 0 }}>
                Executado em {new Date(testReport.startedAtMs).toLocaleString("pt-BR")} · duração {(testReport.durationMs / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s. Ping pode ser bloqueado por
                alguns roteadores e servidores: confira também o resultado da conexão HTTPS e dos nomes.
              </p>
            </>
          )}
        </div>
      </Panel>

      {report && (
        <div className="toolbar">
          <span className="text-dim text-small">Resumo em texto com os adaptadores{testReport ? " e o resultado do teste" : ""}.</span>
          <span className="toolbar__spacer" />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copy()}>
            <Icon name="file" size={13} />
            Copiar resumo
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={saving}>
            <Icon name="download" size={13} />
            {saving ? "Aguardando…" : "Salvar como .txt"}
          </button>
        </div>
      )}
    </div>
  );
}

function AdapterCard({ a }: { a: AdapterDetail }) {
  const noDhcp = a.ipv4.length > 0 && a.ipv4.every((i) => isApipa(i.address));
  return (
    <section className="sys-card">
      <header className="sys-card__head">
        <Icon name={a.kind === "wifi" ? "wifi" : "network"} size={16} />
        <h3 className="sys-card__title">{a.name}</h3>
        <Badge kind="neutral">{KIND_LABEL[a.kind]}</Badge>
        {a.connected === null ? <Badge kind="pending">Estado desconhecido</Badge> : a.connected ? <Badge kind="ok">Conectado</Badge> : <Badge kind="neutral">Desconectado</Badge>}
        {noDhcp && (
          <span title="Endereço 169.254.x.x: o adaptador não recebeu IP de um servidor DHCP.">
            <Badge kind="warn">Sem DHCP</Badge>
          </span>
        )}
      </header>
      <div className="sys-card__body">
        <dl className="kv">
          <dt>Placa</dt>
          <dd>{a.description ?? NA}</dd>
          <dt>IPv4 / máscara</dt>
          <dd className="mono">{a.ipv4.length ? a.ipv4.map((i) => (i.mask ? `${i.address} / ${i.mask}` : i.address)).join(", ") : "—"}</dd>
          <dt>IPv6</dt>
          <dd className="mono">{a.ipv6.length ? a.ipv6.join(", ") : "—"}</dd>
          <dt>Gateway</dt>
          <dd className="mono">{a.gateways.length ? a.gateways.join(", ") : "—"}</dd>
          <dt>DNS</dt>
          <dd className="mono">{a.dns.length ? a.dns.join(", ") : "—"}</dd>
          <dt>DHCP</dt>
          <dd>
            {a.dhcp === null ? NA : a.dhcp ? `Ativado${a.dhcpServer ? ` (servidor ${a.dhcpServer})` : ""}` : "Desativado (IP fixo)"}
          </dd>
          <dt>Velocidade do link</dt>
          <dd>{formatSpeed(a.linkSpeedBps)}</dd>
          {a.dnsSuffix && (
            <>
              <dt>Sufixo DNS</dt>
              <dd className="mono">{a.dnsSuffix}</dd>
            </>
          )}
        </dl>
      </div>
    </section>
  );
}
