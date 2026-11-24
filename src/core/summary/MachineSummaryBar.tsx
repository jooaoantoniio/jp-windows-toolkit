import { Icon } from "../components/common/Icon";
import { buildChips, type ChipView, type SummarySources } from "./chips";
import "./MachineSummaryBar.css";

function Chip({ chip }: { chip: ChipView }) {
  const tone = chip.state === "ready" ? chip.tone : chip.state === "unavailable" ? "off" : "loading";
  const value = chip.state === "ready" ? chip.value : chip.state === "loading" ? "Carregando…" : "Indisponível";
  const title = chip.state === "ready" ? chip.hint : chip.state === "unavailable" ? chip.reason : undefined;
  return (
    <li className={`summary-chip tone-${tone}`} title={title ? `${chip.label}: ${title}` : undefined}>
      <span className="summary-chip__dot" aria-hidden="true" />
      <span className="summary-chip__label">{chip.label}</span>
      <strong className="summary-chip__value">{value}</strong>
    </li>
  );
}

interface Props {
  sources: SummarySources;
  onReload: () => void;
}

/** Faixa abaixo da barra superior, visível em todas as abas. */
export function MachineSummaryBar({ sources, onReload }: Props) {
  const chips = buildChips(sources);
  const busy = Object.values(sources).some((s) => s.status === "loading");
  return (
    <section className="summary-bar" aria-label="Resumo da máquina">
      <ul className="summary-bar__chips">
        {chips.map((c) => (
          <Chip key={c.id} chip={c} />
        ))}
      </ul>
      <button type="button" className="summary-bar__reload" onClick={onReload} disabled={busy} aria-label="Atualizar resumo da máquina" title="Atualizar resumo">
        <Icon name="refresh" size={14} />
      </button>
    </section>
  );
}
