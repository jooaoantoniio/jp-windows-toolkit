import { useState } from "react";
import { Icon } from "../../../core/components/common/Icon";
import { useLog } from "../../../core/logging/LogProvider";
import { listPrograms } from "../../../core/services/programs/api";
import { bitlockerChip, buildChips } from "../../../core/summary/chips";
import { useSummary } from "../../../core/summary/SummaryContext";
import { saveReport } from "../../../core/services/system/reportApi";
import { saveEquipmentReport } from "../userbackup/api";
import { buildEquipmentReport, equipmentFileName } from "./report";
import { CHECKLIST_GROUPS, computeItems, progress, toggleChecklist, useChecklistState, type ChecklistGroup, type ItemView } from "../../../core/checklist/store";
import "./ChecklistPanel.css";

const STATUS_LABEL = { done: "Concluído", pending: "Pendente", na: "Não se aplica" } as const;

interface Props {
  /** Abre a ferramenta do cartão (id de um cartão da aba Formatação). */
  onOpenTool: (cardId: string) => void;
}

/** Painel lateral "Checklist da formatação": um item por ferramenta da aba, nos mesmos grupos dos cartões. */
export function ChecklistPanel({ onOpenTool }: Props) {
  const logger = useLog();
  const summary = useSummary();
  const state = useChecklistState();
  const [busy, setBusy] = useState(false);
  // Resultado do último relatório, mostrado no próprio painel (o app não tem mais console de eventos).
  const [result, setResult] = useState<{ kind: "ok" | "warn"; text: string } | null>(null);

  const bl = summary ? bitlockerChip(summary.sources.bitlocker) : null;
  const bitlockerOff = bl?.state === "ready" && bl.value === "Desligado";
  const items = computeItems(state, bitlockerOff);
  const { done, total } = progress(items);
  const pct = Math.round((done / total) * 100);

  const exportReport = async () => {
    if (!summary) return;
    setBusy(true);
    setResult(null);
    try {
      const snap = summary.sources.snapshot;
      const computer = snap.status === "ok" && snap.data.computerName.status === "available" ? snap.data.computerName.value : null;
      const prog = await listPrograms();
      const at = new Date();
      const text = buildEquipmentReport({
        chips: buildChips(summary.sources),
        items,
        programs: prog.status === "ok" ? prog.report.programs : null,
        programsNote: prog.status === "ok" ? undefined : `A lista de programas não pôde ser lida: ${prog.message}`,
        computer,
        generatedAt: at,
      });
      const name = equipmentFileName(computer, at);

      const inBackup = await saveEquipmentReport(text, name);
      if (inBackup.ok) {
        logger.success(`[Checklist] Relatório do equipamento salvo na pasta do backup do usuário: ${inBackup.path}`);
        setResult({ kind: "ok", text: `Relatório salvo na pasta do backup: ${inBackup.path}` });
        return;
      }
      // Sem backup nesta sessão (ou fora do desktop): oferece o "Salvar como" do Windows.
      logger.info(`[Checklist] ${inBackup.message} Escolha onde salvar o relatório.`);
      const r = await saveReport(text, name);
      if (r.status === "saved") {
        logger.success(`[Checklist] Relatório do equipamento salvo em: ${r.path}`);
        setResult({ kind: "ok", text: `Relatório salvo em: ${r.path}` });
      } else if (r.status === "cancelled") {
        logger.info("[Checklist] Salvamento do relatório cancelado.");
        setResult({ kind: "warn", text: "Salvamento cancelado: nenhum arquivo foi criado." });
      } else if (r.status === "error") {
        logger.error(`[Checklist] Não foi possível salvar o relatório: ${r.message}`);
        setResult({ kind: "warn", text: `Não foi possível salvar o relatório: ${r.message}` });
      } else {
        logger.warning(`[Checklist] ${r.message}`, { tag: "indisponivel" });
        setResult({ kind: "warn", text: r.message });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="checklist" aria-labelledby="checklist-title">
      <header className="checklist__head">
        <h2 id="checklist-title" className="checklist__title">
          Checklist da formatação
        </h2>
        <span className="checklist__count" aria-live="polite">
          {done} de {total}
        </span>
      </header>

      <div className="checklist__bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Progresso do checklist">
        <span className="checklist__bar-fill" style={{ width: `${pct}%` }} />
      </div>

      {(Object.keys(CHECKLIST_GROUPS) as ChecklistGroup[]).map((group) => (
        <section key={group} className="checklist__group" aria-labelledby={`checklist-group-${group}`}>
          <h3 id={`checklist-group-${group}`} className="checklist__group-title">
            {CHECKLIST_GROUPS[group]}
          </h3>
          <ul className="checklist__list">
            {items
              .filter((item) => item.def.group === group)
              .map((item) => (
                <ChecklistRow key={item.def.id} item={item} onOpenTool={onOpenTool} />
              ))}
          </ul>
        </section>
      ))}

      <button type="button" className="btn btn-ghost btn-sm checklist__export" onClick={() => void exportReport()} disabled={busy || !summary} aria-busy={busy}>
        <Icon name="report" size={14} />
        {busy ? "Gerando relatório…" : "Exportar relatório do equipamento"}
      </button>
      {result && (
        <p className={`checklist__result is-${result.kind}`} role="status">
          {result.text}
        </p>
      )}
      <p className="checklist__note">O relatório (TXT) leva o resumo da máquina, a lista de programas e este checklist. Fica na pasta do último backup do usuário; sem backup, você escolhe onde salvar. Não leva chave de produto nem chave de recuperação.</p>
    </aside>
  );
}

function ChecklistRow({ item, onOpenTool }: { item: ItemView; onOpenTool: (cardId: string) => void }) {
  const { def, status, by } = item;
  const na = status === "na";
  const checked = status !== "pending";
  const inputId = `chk-${def.id}`;
  return (
    <li className={`checklist__item is-${status}`}>
      <input
        id={inputId}
        type="checkbox"
        className="checklist__box"
        checked={checked}
        disabled={na}
        onChange={() => toggleChecklist(def.id, checked)}
        aria-describedby={`${inputId}-state`}
      />
      <div className="checklist__text">
        <label htmlFor={inputId} className="checklist__label" title={def.hint}>
          {def.label}
        </label>
        <span id={`${inputId}-state`} className="checklist__state">
          {STATUS_LABEL[status]}
          {by === "auto" && " · automático"}
          {by === "manual" && " · marcado por você"}
          {na && " · BitLocker desligado"}
        </span>
      </div>
      <button type="button" className="checklist__open" onClick={() => onOpenTool(def.card)} aria-label={`Abrir a ferramenta: ${def.label}`} title="Abrir a ferramenta">
        <Icon name="chevronRight" size={16} />
      </button>
    </li>
  );
}
