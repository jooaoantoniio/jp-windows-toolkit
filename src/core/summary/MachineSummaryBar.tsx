import { Icon, type IconName } from "../components/common/Icon";
import { buildChips, type ChipId, type ChipView, type SummarySources } from "./chips";
import "./MachineSummaryBar.css";

const ICONS: Record<ChipId, IconName> = {
  windows: "windows",
  cpu: "chip",
  ram: "memory",
  disco: "disk",
  ativacao: "key",
  bitlocker: "lock",
};

const TONE_TEXT: Record<string, string> = { ok: "OK", warn: "Atenção", bad: "Problema" };

function Chip({ chip }: { chip: ChipView }) {
  const tone = chip.state === "ready" ? chip.tone : chip.state === "unavailable" ? "off" : "loading";
  const value = chip.state === "ready" ? chip.value : chip.state === "loading" ? "Carregando…" : "Indisponível";
  const hint = chip.state === "ready" ? chip.hint : chip.state === "unavailable" ? chip.reason : undefined;
  const title = [`${chip.label}: ${value}`, hint].filter(Boolean).join(" — ");
  return (
    <li className={`summary-chip tone-${tone}`} title={title}>
      <span className="summary-chip__icon" aria-hidden="true">
        <Icon name={ICONS[chip.id]} size={18} />
      </span>
      <span className="summary-chip__text">
        <span className="summary-chip__label">
          {chip.label}
          {TONE_TEXT[tone] && <span className="summary-chip__dot" aria-label={TONE_TEXT[tone]} role="img" />}
        </span>
        <strong className="summary-chip__value">{value}</strong>
      </span>
    </li>
  );
}

interface Props {
  sources: SummarySources;
  onReload: () => void;
}

/**
 * Indicadores do computador no topo do conteúdo (Formatação e Sistema): cartões compactos com valores REAIS das
 * leituras que o app já faz. O que não foi possível ler aparece como "Indisponível", nunca com valor inventado.
 */
export function MachineSummaryBar({ sources, onReload }: Props) {
  const chips = buildChips(sources);
  const busy = Object.values(sources).some((s) => s.status === "loading");
  return (
    <div className="summary-bar-wrap">
      <section className="summary-bar" aria-label="Resumo da máquina">
        <ul className="summary-bar__chips">
          {chips.map((c) => (
            <Chip key={c.id} chip={c} />
          ))}
        </ul>
        <button type="button" className="summary-bar__reload" onClick={onReload} disabled={busy} aria-label="Atualizar resumo da máquina" title="Atualizar resumo">
          <Icon name="refresh" size={15} />
        </button>
      </section>
    </div>
  );
}
