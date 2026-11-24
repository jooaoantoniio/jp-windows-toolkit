import { useEffect, useState } from "react";
import { useCurrentFeature } from "../../../core/components/feature/FeatureContext";
import { useSessionState } from "../../../core/lib/sessionState";
import { useLog } from "../../../core/logging/LogProvider";
import { readMemorySlots, type MemorySlotsResult } from "../memslots/api";

type State = MemorySlotsResult | { status: "never" } | { status: "loading" };

/** Capacidade arredondada em GB, como o Windows mostra os pentes (8 GB, 16 GB…). */
const gb = (bytes: number) => `${Math.round(bytes / 1024 ** 3).toLocaleString("pt-BR")} GB`;
const mhz = (v: number | null) => (v === null ? "—" : `${v.toLocaleString("pt-BR")} MHz`);

/**
 * Slots de memória do cartão "Memória RAM" (Diagnóstico do Sistema): total de slots, pentes instalados,
 * slots livres e capacidade/velocidade de cada pente. Lê uma vez por sessão; "Ler de novo" refaz a leitura.
 */
export function MemorySlotsInfo({ demo }: { demo: boolean }) {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const [state, setState] = useSessionState<State>("b1.memslots", { status: "never" });
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setBusy(true);
    setState({ status: "loading" });
    const r = await readMemorySlots();
    setState(r);
    setBusy(false);
    if (r.status === "ok") {
      const s = r.slots;
      logger.success(
        `${prefix} Memória: ${s.totalSlots ?? "?"} slot(s), ${s.installed} pente(s) instalado(s), ${s.freeSlots ?? "?"} livre(s).`,
        { operation: feature.id },
      );
    } else if (r.status === "error") logger.error(`${prefix} Slots de memória: ${r.message}`, { operation: feature.id });
  };

  useEffect(() => {
    if (runtime === "tauri" && state.status === "never") void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtime]);

  if (demo) return <p className="sys-card__muted">Slots e pentes: disponíveis só na leitura real.</p>;
  if (state.status === "never" || state.status === "loading") return <p className="sys-card__muted">Lendo slots de memória…</p>;
  if (state.status !== "ok") return <p className="sys-card__muted">Slots de memória: {state.message}</p>;

  const s = state.slots;
  return (
    <div className="mem-slots">
      <dl className="kv mem-slots__summary">
        <dt>Total de slots</dt>
        <dd>{s.totalSlots ?? <span className="text-dim" title="O Windows não informou o total de slots desta placa-mãe.">Não informado</span>}</dd>
        <dt>Pentes instalados</dt>
        <dd>{s.installed}</dd>
        <dt>Slots livres</dt>
        <dd>{s.freeSlots ?? <span className="text-dim">Não informado</span>}</dd>
      </dl>
      {s.modules.length > 0 && (
        <ul className="mem-slots__list" aria-label="Pentes de memória instalados">
          {s.modules.map((m, i) => (
            <li key={`${m.slot ?? "slot"}-${i}`} className="mem-slots__item">
              <span className="mem-slots__slot mono">{m.slot ?? "Slot não informado"}</span>
              <span className="mem-slots__specs">
                <strong>{m.capacityBytes === null ? "Capacidade não informada" : gb(m.capacityBytes)}</strong> · {mhz(m.speedMhz)}
                {m.configuredSpeedMhz !== null && m.speedMhz !== null && m.configuredSpeedMhz !== m.speedMhz && (
                  <span className="text-dim" title="Velocidade em que o pente está funcionando agora">
                    {" "}
                    (em uso: {mhz(m.configuredSpeedMhz)})
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn btn-ghost btn-sm mem-slots__reload" onClick={() => void load()} disabled={busy}>
        {busy ? "Lendo…" : "Ler slots de novo"}
      </button>
    </div>
  );
}
