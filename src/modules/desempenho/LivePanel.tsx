import { useEffect, useRef, useState } from "react";
import { Icon } from "../../core/components/common/Icon";
import { formatBytes } from "../../core/lib/format";
import { detectRuntime } from "../../core/lib/runtime";
import { readSessionState, writeSessionState } from "../../core/lib/sessionState";
import { listStartup, readLive, readTemperatures, type LiveSample, type Temperatures } from "./api";
import { Bar, STARTUP_COUNT_KEY } from "./shared";
import { formatUptime, pctText } from "./view";
import "./desempenho.css";

const LIVE_MS = 2000;
const TEMP_MS = 30000;

/**
 * Painel lateral do módulo F: CPU, RAM, disco, espaço livre, temperaturas (quando o hardware informa), tempo
 * ligado, processos e programas de inicialização. Lê a cada 2 s só enquanto está na tela e a janela visível.
 */
export function LivePanel({ onOpenTool }: { onOpenTool: (id: string) => void }) {
  const desktop = detectRuntime() === "tauri";
  const [live, setLive] = useState<LiveSample | null>(null);
  const [temps, setTemps] = useState<Temperatures | null>(null);
  const [startup, setStartup] = useState<number | null>(() => readSessionState<number | null>(STARTUP_COUNT_KEY, null));
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    if (!desktop) return;
    let alive = true;
    const tick = async () => {
      if (busy.current || document.hidden) return;
      busy.current = true;
      const r = await readLive();
      busy.current = false;
      if (!alive) return;
      if (r.status === "ok") {
        setLive(r.value);
        setError(null);
      } else setError(r.message);
    };
    const temp = async () => {
      if (document.hidden) return;
      const r = await readTemperatures();
      if (alive && r.status === "ok") setTemps(r.value);
    };
    void tick();
    void temp();
    // A lista de inicialização confere assinaturas (alguns segundos): lida uma vez por sessão; F5 atualiza.
    if (readSessionState<number | null>(STARTUP_COUNT_KEY, null) === null)
      void listStartup().then((r) => {
        if (r.status !== "ok") return;
        const n = r.value.filter((e) => e.enabled).length;
        writeSessionState(STARTUP_COUNT_KEY, n);
        if (alive) setStartup(n);
      });
    const a = window.setInterval(tick, LIVE_MS);
    const b = window.setInterval(temp, TEMP_MS);
    return () => {
      alive = false;
      window.clearInterval(a);
      window.clearInterval(b);
    };
  }, [desktop]);

  const diskUsed = live?.diskTotalBytes && live.diskFreeBytes !== null ? ((live.diskTotalBytes - live.diskFreeBytes) / live.diskTotalBytes) * 100 : null;

  return (
    <aside className="perf-live" aria-label="Desempenho em tempo real">
      <div className="perf-live__head">
        <h2 className="perf-live__title">
          <span className={`perf-live__dot${live && !error ? "" : " is-off"}`} aria-hidden="true" />
          Tempo real
        </h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenTool("desempenho-diagnostico")}>
          <Icon name="search" size={13} />
          Diagnóstico
        </button>
      </div>

      {!desktop && <p className="perf-live__note">Disponível apenas no aplicativo desktop.</p>}
      {error && <p className="perf-live__note">Leitura indisponível: {error}</p>}

      <Meter label="CPU" value={live?.cpuPercent ?? null} sub={live && live.cpuPercent === null ? "Calculando…" : undefined} />
      <Meter label="Memória (RAM)" value={live?.ramPercent ?? null} sub={live?.ramTotalBytes ? `${formatBytes(live.ramUsedBytes ?? 0)} de ${formatBytes(live.ramTotalBytes)}` : undefined} />
      <Meter label="Disco (atividade)" value={live?.diskPercent ?? null} />
      <Meter
        label={`Espaço usado ${live?.systemDrive ?? ""}`}
        value={diskUsed}
        tone={diskUsed === null ? "ok" : diskUsed >= 90 ? "error" : diskUsed >= 80 ? "warn" : "ok"}
        sub={live?.diskFreeBytes !== null && live?.diskFreeBytes !== undefined ? `${formatBytes(live.diskFreeBytes)} livres` : undefined}
      />

      <dl className="perf-live__facts">
        <dt>
          <Icon name="thermometer" size={12} /> CPU
        </dt>
        <dd>{temps?.cpuCelsius != null ? `${temps.cpuCelsius.toFixed(0)} °C` : temps ? "Sem suporte" : "—"}</dd>
        <dt>
          <Icon name="thermometer" size={12} /> GPU
        </dt>
        <dd>{temps?.gpuCelsius != null ? `${temps.gpuCelsius.toFixed(0)} °C` : temps ? "Sem suporte" : "—"}</dd>
        <dt>Ligado há</dt>
        <dd>{formatUptime(live?.uptimeSeconds ?? null)}</dd>
        <dt>Processos</dt>
        <dd>{live?.processes ?? "—"}</dd>
        <dt>Inicialização</dt>
        <dd>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenTool("desempenho-inicializacao")} title="Abrir a Otimização de Inicialização (F5)">
            {startup === null ? "—" : `${startup} ativos`}
          </button>
        </dd>
      </dl>
      {temps && temps.cpuCelsius === null && <p className="perf-live__note">{temps.note}</p>}
    </aside>
  );
}

function Meter({ label, value, sub, tone }: { label: string; value: number | null; sub?: string; tone?: "ok" | "warn" | "error" }) {
  return (
    <div className="perf-meter">
      <div className="perf-meter__row">
        <span className="perf-meter__label">{label}</span>
        <span className="perf-meter__value">{pctText(value)}</span>
      </div>
      <Bar value={value} tone={tone} />
      {sub && <span className="perf-meter__sub">{sub}</span>}
    </div>
  );
}
