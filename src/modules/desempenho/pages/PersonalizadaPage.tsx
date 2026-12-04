import { Badge } from "../../../core/components/feature/Badge";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { useSessionState } from "../../../core/lib/sessionState";
import { AdminNotice, DesktopOnly } from "../shared";
import { checkCustomSteps, PROFILE_STEPS, STEP_GROUPS, STEPS } from "../view";
import { OptimizeRunner } from "./OptimizeRunner";

const POWER = ["energia-equilibrado", "energia-alto-desempenho"];

/** F3 — Otimização personalizada: o técnico escolhe cada passo. */
export function PersonalizadaPage() {
  const [selected, setSelected] = useSessionState<string[]>("desempenho:personalizada", [...PROFILE_STEPS.equilibrado]);
  const recycle = selected.includes("esvaziar-lixeira");
  // A Lixeira vai pela autorização (o backend só a executa assim); os outros passos vão na lista.
  const steps = STEPS.map((s) => s.id).filter((id) => selected.includes(id) && id !== "esvaziar-lixeira");
  const blocked = checkCustomSteps(recycle ? [...steps, "esvaziar-lixeira"] : steps);

  const toggle = (id: string, on: boolean) => {
    let next = selected.filter((x) => x !== id);
    if (on) {
      // Só um plano de energia por vez.
      if (POWER.includes(id)) next = next.filter((x) => !POWER.includes(x));
      next.push(id);
    }
    setSelected(next);
  };

  return (
    <div className="stack">
      <DesktopOnly />
      <AdminNotice what="Sem administrador, os passos marcados como Admin são pulados." />
      <Panel
        title="Escolha os passos"
        icon="settings"
        actions={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setSelected([...PROFILE_STEPS.equilibrado])}>
              Como Equilibrado
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setSelected([...PROFILE_STEPS["alto-desempenho"]])}>
              Como Alto Desempenho
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setSelected([])}>
              Limpar
            </button>
          </>
        }
      >
        <div className="stack">
          <div className="perf-steps">
            {STEP_GROUPS.map((g) => (
              <div key={g.id} className="perf-steps__group">
                <h3>{g.title}</h3>
                <ul className="perf-steps__list">
                  {STEPS.filter((s) => s.group === g.id).map((s) => (
                    <li key={s.id}>
                      <label className="perf-step">
                        <input type="checkbox" className="checkbox" checked={selected.includes(s.id)} onChange={(e) => toggle(s.id, e.target.checked)} />
                        <span className="perf-step__text">
                          <span>
                            {s.label} {s.admin && <Badge kind="neutral">Admin</Badge>} {s.id === "esvaziar-lixeira" && <Badge kind="warn">Irreversível</Badge>}
                          </span>
                          <span className="perf-step__hint">{s.hint}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {recycle && (
            <Notice variant="warn" title="A Lixeira será esvaziada.">
              Marcar este passo é a sua autorização. Os arquivos da Lixeira não podem ser recuperados depois.
            </Notice>
          )}
          <OptimizeRunner profile="personalizado" steps={steps} authorizeRecycle={recycle} blocked={blocked} title="Otimização personalizada" />
        </div>
      </Panel>
    </div>
  );
}
