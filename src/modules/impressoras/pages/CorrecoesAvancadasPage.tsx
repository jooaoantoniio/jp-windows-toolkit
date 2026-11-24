import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../../core/components/common/ConfirmDialog";
import { Icon } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import {
  applyRegistryFix,
  lastRegistryFix,
  listDrivers,
  revertRegistryFix,
  runAdvanced,
  type DriverInfo,
  type LastRegistryFix,
  type RegistryFixId,
  type Result,
  type Step,
} from "../printers/api";
import { ActivityLog, AdminNotice, blockReason, requestRestart, usePrinters, useStepLogger } from "./shared";
import "./impressoras.css";

/** Mesmas regras do backend (`parse::printer_ip`), para avisar antes de enviar. */
export function validIp(raw: string): boolean {
  const s = raw.trim();
  const parts = s.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p) || (p.length > 1 && p.startsWith("0")) || Number(p) > 255)) return false;
  return !["0.0.0.0", "255.255.255.255"].includes(s) && !s.startsWith("127.") && !(Number(parts[0]) >= 224 && Number(parts[0]) <= 239);
}

interface Pending {
  title: string;
  message: string;
  danger?: boolean;
  run: () => Promise<void>;
}

const REGISTRY: { id: RegistryFixId; title: string; what: string; warning: string; danger?: boolean }[] = [
  {
    id: "erro-11b",
    title: "Erro 0x0000011b (impressora compartilhada)",
    what: "Cria RpcAuthnLevelPrivacyEnabled = 0 (DWORD) em HKLM\\System\\CurrentControlSet\\Control\\Print e reinicia o Spooler.",
    warning: "Reduz a segurança da impressão em rede. Em versões recentes do Windows esta chave pode não ter efeito.",
  },
  {
    id: "erro-709",
    title: "Erro 0x00000709 / \"a operação não pôde ser concluída\" (Windows 11 22H2+)",
    what: "Cria RpcUseNamedPipeProtocol = 1 e RpcProtocols = 7 (DWORD) em HKLM\\Software\\Policies\\Microsoft\\Windows NT\\Printers\\RPC e reinicia o Spooler.",
    warning: "Muda o protocolo usado para conectar a impressoras compartilhadas. Pode ser preciso reiniciar o computador.",
  },
  {
    id: "erro-bcb",
    title: "Erro 0x00000bcb (pede senha de administrador para instalar driver)",
    what: "Cria RestrictDriverInstallationToAdministrators = 0 (DWORD) em HKLM\\Software\\Policies\\Microsoft\\Windows NT\\Printers\\PointAndPrint e reinicia o Spooler.",
    warning: "ISTO REABRE A FALHA DE SEGURANÇA PRINTNIGHTMARE. Use só para instalar o driver e REVERTA logo depois, com o botão \"Reverter última correção de registro\".",
    danger: true,
  },
];

export function CorrecoesAvancadasPage() {
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  const { report, scan, selected, setSelected } = usePrinters(prefix);
  const logSteps = useStepLogger(prefix);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [newIp, setNewIp] = useState("");
  const [addIp, setAddIp] = useState("");
  const [addName, setAddName] = useState("");
  const [addDriver, setAddDriver] = useState("");
  const [drivers, setDrivers] = useState<DriverInfo[] | null>(null);
  const [orphans, setOrphans] = useState<string[]>([]);
  const [last, setLast] = useState<LastRegistryFix | null>(null);
  const [restartHint, setRestartHint] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const refreshLast = async () => {
    const r = await lastRegistryFix();
    setLast(r.status === "ok" ? r.value : null);
  };
  const refreshDrivers = async () => {
    const r = await listDrivers();
    if (r.status === "ok") {
      setDrivers(r.value);
      setOrphans([]);
    }
  };

  useEffect(() => {
    if (!desktop) return;
    if (!report) void scan();
    void refreshDrivers();
    void refreshLast();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop]);

  /** Executa uma ação com o resultado no registro de atividades e na tela. */
  const exec = async <T extends { ok: boolean; steps: Step[] }>(title: string, call: () => Promise<Result<T>>, after?: (v: T) => void) => {
    setPending(null);
    setBusy(true);
    setResult(null);
    const v = logSteps<T>(title, await call());
    setBusy(false);
    setResult(v ? { ok: v.ok, text: v.ok ? `${title}: concluído.` : `${title}: ${v.steps.filter((s) => s.level === "error").map((s) => s.message).join(" ") || "não foi concluído."}` } : { ok: false, text: `${title}: não foi executado. Veja o registro de atividades.` });
    if (v) after?.(v);
    await scan();
  };

  const adminReason = blockReason(report, { admin: true, busy });
  const printerReason = blockReason(report, { admin: true, printer: selected, busy });
  const sel = report?.printers.find((p) => p.name === selected) ?? null;
  const installed = (drivers ?? []).map((d) => d.name);
  // Drivers do próprio Windows (Microsoft) nunca entram na lista: removê-los pode atrapalhar a impressão.
  const orphanList = (drivers ?? []).filter((d) => d.usedBy === 0 && !d.builtin);

  return (
    <div className="stack">
      <AdminNotice report={report} />

      <Panel title="Impressora selecionada" icon="printer">
        <div className="field">
          <label className="field__label" htmlFor="adv-printer">
            As correções desta tela valem para:
          </label>
          <select id="adv-printer" className="input" value={selected ?? ""} onChange={(e) => setSelected(e.target.value || null)} disabled={!report}>
            <option value="">{report ? "Escolha uma impressora" : "Escaneando…"}</option>
            {report?.printers.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
                {p.ip ? ` — ${p.ip}` : p.port ? ` — ${p.port}` : ""}
              </option>
            ))}
          </select>
        </div>
      </Panel>

      {result && (
        <Notice variant={result.ok ? "safe" : "warn"} title={result.ok ? "Correção concluída." : "Correção não concluída."}>
          {result.text}
        </Notice>
      )}
      {restartHint && (
        <Notice variant="info" title="Reinicie o computador para a correção valer por completo.">
          <button type="button" className="btn btn-ghost btn-sm" onClick={requestRestart}>
            <Icon name="power" size={13} />
            Reiniciar PC
          </button>
        </Notice>
      )}

      <Panel title="Impressora e porta" icon="network">
        <div className="adv-grid">
          <section className="adv-card">
            <h3>Reinstalar a impressora</h3>
            <p className="text-dim text-small">Guarda nome, driver e IP; remove a impressora; recria a porta TCP/IP e adiciona de novo com o mesmo driver. Só para impressoras em porta TCP/IP.</p>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={!desktop || printerReason !== undefined || !sel?.ip}
              title={printerReason ?? (!sel?.ip ? "A impressora selecionada não usa porta TCP/IP com IP." : undefined)}
              onClick={() => setPending({ title: "Reinstalar a impressora", message: `A impressora "${selected}" será removida e adicionada de novo (driver "${sel?.driver ?? "?"}", IP ${sel?.ip}). Os trabalhos na fila dela serão perdidos. Continuar?`, run: () => exec("Reinstalar a impressora", () => runAdvanced("reinstall", { printer: selected! })) })}
            >
              Reinstalar
            </button>
          </section>

          <section className="adv-card">
            <h3>Recriar a porta com um IP novo</h3>
            <p className="text-dim text-small">Use quando a impressora mudou de IP (DHCP). Cria a porta TCP/IP para o IP novo e liga a impressora a ela.</p>
            <div className="adv-inline">
              <input className="input mono" placeholder="192.168.0.50" value={newIp} onChange={(e) => setNewIp(e.target.value)} aria-label="IP novo" inputMode="decimal" />
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!desktop || printerReason !== undefined || !validIp(newIp)}
                title={printerReason ?? (!validIp(newIp) ? "Digite um IP válido." : undefined)}
                onClick={() => setPending({ title: "Recriar porta TCP/IP", message: `"${selected}" passará a imprimir em ${newIp.trim()} (porta IP_${newIp.trim()}). Continuar?`, run: () => exec("Recriar porta TCP/IP", () => runAdvanced("recreate-port", { printer: selected!, ip: newIp.trim() })) })}
              >
                Recriar porta
              </button>
            </div>
            {newIp && !validIp(newIp) && <p className="adv-error">IP inválido (ex.: 192.168.0.50).</p>}
          </section>

          <section className="adv-card">
            <h3>Adicionar impressora por IP</h3>
            <p className="text-dim text-small">Cria a porta TCP/IP e adiciona a impressora com um driver que já está instalado.</p>
            <div className="adv-form">
              <input className="input mono" placeholder="IP (ex.: 192.168.0.50)" value={addIp} onChange={(e) => setAddIp(e.target.value)} aria-label="IP da impressora" inputMode="decimal" />
              <input className="input" placeholder="Nome (ex.: HP Recepção)" value={addName} onChange={(e) => setAddName(e.target.value)} aria-label="Nome da impressora" maxLength={200} />
              <select className="input" value={addDriver} onChange={(e) => setAddDriver(e.target.value)} aria-label="Driver">
                <option value="">{drivers ? "Escolha o driver" : "Lendo drivers…"}</option>
                {installed.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!desktop || adminReason !== undefined || !validIp(addIp) || !addName.trim() || !addDriver}
                title={adminReason}
                onClick={() => setPending({ title: "Adicionar impressora por IP", message: `Adicionar "${addName.trim()}" em ${addIp.trim()} com o driver "${addDriver}"?`, run: () => exec("Adicionar impressora por IP", () => runAdvanced("add-by-ip", { ip: addIp.trim(), printer: addName.trim(), driver: addDriver }), (v) => v.ok && setAddName("")) })}
              >
                Adicionar
              </button>
            </div>
          </section>
        </div>
      </Panel>

      <Panel title="Drivers órfãos" icon="chip" badge={drivers ? <Badge kind={orphanList.length ? "warn" : "ok"}>{orphanList.length} sem uso</Badge> : undefined}>
        <div className="stack">
          <p className="text-dim text-small" style={{ margin: 0 }}>Drivers instalados que nenhuma impressora usa. Removê-los não afeta as impressoras atuais. Os drivers do próprio Windows não aparecem aqui.</p>
          {orphanList.length === 0 ? (
            <p className="text-dim text-small" style={{ margin: 0 }}>{drivers ? "Nenhum driver órfão." : "Lendo drivers…"}</p>
          ) : (
            <ul className="adv-checklist">
              {orphanList.map((d) => (
                <li key={d.name}>
                  <label>
                    <input type="checkbox" checked={orphans.includes(d.name)} onChange={(e) => setOrphans(e.target.checked ? [...orphans, d.name] : orphans.filter((n) => n !== d.name))} />
                    {d.name}
                  </label>
                </li>
              ))}
            </ul>
          )}
          <div className="toolbar">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={!desktop || adminReason !== undefined || orphans.length === 0}
              title={adminReason}
              onClick={() => setPending({ title: "Remover drivers órfãos", message: `Remover ${orphans.length} driver(s): ${orphans.join(", ")}? Cada um é conferido de novo antes (se alguma impressora usar, não é removido).`, run: () => exec("Remover drivers órfãos", () => runAdvanced("remove-orphan-drivers", { drivers: orphans }), () => void refreshDrivers()) })}
            >
              Remover selecionados
            </button>
          </div>
        </div>
      </Panel>

      <Panel title="Descoberta de rede" icon="wifi">
        <div className="toolbar">
          <span className="text-dim text-small">Coloca FDResPub, fdPHost, SSDPSRV e upnphost como Automático e inicia os quatro (ajuda o Windows a encontrar impressoras na rede).</span>
          <span className="toolbar__spacer" />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={!desktop || adminReason !== undefined}
            title={adminReason}
            onClick={() => setPending({ title: "Ativar descoberta de rede", message: "Configurar os 4 serviços de descoberta como Automático e iniciá-los?", run: () => exec("Ativar descoberta de rede", () => runAdvanced("enable-discovery")) })}
          >
            Ativar serviços
          </button>
        </div>
      </Panel>

      <Panel title="Correções de registro" icon="settings">
        <div className="stack">
          <Notice variant="info" title="Antes de cada correção, o app faz backup.">
            A chave é exportada para um arquivo .reg em %ProgramData%\ToolkitTecnico\Backups (com data e hora) e os valores anteriores ficam
            guardados para o botão "Reverter última correção de registro". Depois de cada correção o Spooler é reiniciado.
          </Notice>
          {REGISTRY.map((f) => (
            <section key={f.id} className={`adv-card${f.danger ? " is-danger" : ""}`}>
              <h3>{f.title}</h3>
              <p className="text-small">{f.what}</p>
              {f.danger ? (
                <Notice variant="danger" title="Atenção: risco de segurança">
                  {f.warning}
                </Notice>
              ) : (
                <p className="text-dim text-small">{f.warning}</p>
              )}
              <button
                type="button"
                className={`btn btn-sm ${f.danger ? "btn-danger" : "btn-ghost"}`}
                disabled={!desktop || adminReason !== undefined}
                title={adminReason}
                onClick={() =>
                  setPending({
                    title: f.title,
                    message: `${f.what} ${f.warning} Continuar?`,
                    danger: f.danger,
                    run: () =>
                      exec(f.title, () => applyRegistryFix(f.id), (v) => {
                        if ("suggestsRestart" in v && v.ok && v.suggestsRestart) setRestartHint(true);
                        void refreshLast();
                      }),
                  })
                }
              >
                Aplicar correção
              </button>
            </section>
          ))}
          <div className="toolbar">
            <span className="text-dim text-small">{last ? `Última correção: ${last.title} (${last.appliedAt}).` : "Nenhuma correção de registro aplicada pelo app."}</span>
            <span className="toolbar__spacer" />
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={!desktop || adminReason !== undefined || !last}
              title={adminReason}
              onClick={() =>
                setPending({
                  title: "Reverter última correção de registro",
                  message: `Desfazer "${last?.title}"? Os valores anteriores serão restaurados (ou apagados, se não existiam) e o Spooler será reiniciado.`,
                  run: () => exec("Reverter última correção de registro", revertRegistryFix, () => { setRestartHint(true); void refreshLast(); }),
                })
              }
            >
              <Icon name="refresh" size={13} />
              Reverter última correção de registro
            </button>
          </div>
        </div>
      </Panel>

      <ActivityLog />

      <ConfirmDialog
        open={pending !== null}
        icon="alert"
        title={pending?.title ?? ""}
        message={pending?.message ?? ""}
        confirmLabel="Confirmar"
        danger={pending?.danger}
        onConfirm={() => pending && void pending.run()}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}
