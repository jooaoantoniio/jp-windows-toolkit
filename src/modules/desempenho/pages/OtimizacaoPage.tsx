import { Icon } from "../../../core/components/common/Icon";
import { Notice } from "../../../core/components/feature/Notice";
import { Panel } from "../../../core/components/feature/Panel";
import { openTool } from "../../../core/lib/navigation";
import { useSessionState } from "../../../core/lib/sessionState";
import { AdminNotice, DesktopOnly } from "../shared";
import { PROFILE_STEPS, stepLabel } from "../view";
import { OptimizeRunner } from "./OptimizeRunner";

type AutoProfile = "equilibrado" | "alto-desempenho";

const PROFILES: { id: AutoProfile; title: string; desc: string }[] = [
  { id: "equilibrado", title: "Equilibrado", desc: "Ponto de restauração, limpeza básica de temporários, revisão (sem alterar) da inicialização, espaço e processos, e plano de energia Equilibrado." },
  { id: "alto-desempenho", title: "Alto Desempenho", desc: "Tudo do Equilibrado, mais caches de shaders, relatórios de erro, logs antigos, TRIM do SSD e plano Alto Desempenho (em notebook fica no Equilibrado)." },
];

/** F2 — Otimização automática segura, por perfil. */
export function OtimizacaoPage() {
  const [profile, setProfile] = useSessionState<AutoProfile>("desempenho:perfil", "equilibrado");
  const [recycle, setRecycle] = useSessionState<boolean>("desempenho:perfil-lixeira", false);
  const steps = PROFILE_STEPS[profile];

  return (
    <div className="stack">
      <DesktopOnly />
      <AdminNotice what="Sem administrador, o ponto de restauração, a limpeza do Windows e o TRIM são pulados (o resto funciona)." />
      <Notice variant="safe" title="Otimização segura.">
        Nunca desliga Defender, Firewall, Windows Update ou serviços essenciais, de rede, áudio, impressão ou domínio; não apaga arquivos pessoais; não altera registro sem backup;
        nunca desfragmenta SSD. Programas de inicialização e serviços só são analisados — alterar é sempre manual (F5, F6).
      </Notice>

      <Panel title="Perfil" icon="rocket">
        <div className="stack">
          <div className="perf-profiles" role="radiogroup" aria-label="Perfil de otimização">
            {PROFILES.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={profile === p.id} className={`perf-profile${profile === p.id ? " is-selected" : ""}`} onClick={() => setProfile(p.id)}>
                <span className="perf-profile__title">
                  <Icon name={p.id === "equilibrado" ? "gauge" : "rocket"} size={16} />
                  {p.title}
                </span>
                <span className="perf-profile__desc">{p.desc}</span>
              </button>
            ))}
            <button type="button" className="perf-profile" onClick={() => openTool("desempenho-personalizada")}>
              <span className="perf-profile__title">
                <Icon name="settings" size={16} />
                Personalizado
              </span>
              <span className="perf-profile__desc">Escolha passo a passo o que executar (F3).</span>
            </button>
          </div>

          <div>
            <h3 className="text-small text-dim">Passos deste perfil</h3>
            <ol className="doc-steps">
              {steps.map((s) => (
                <li key={s}>{stepLabel(s)}</li>
              ))}
              {recycle && <li>Esvaziar a Lixeira (autorizado)</li>}
            </ol>
          </div>

          <label className="perf-step">
            <input type="checkbox" className="checkbox" checked={recycle} onChange={(e) => setRecycle(e.target.checked)} />
            <span className="perf-step__text">
              Autorizo esvaziar a Lixeira
              <span className="perf-step__hint">Fica desligado por padrão: os arquivos da Lixeira não podem ser recuperados depois.</span>
            </span>
          </label>

          <OptimizeRunner profile={profile} steps={steps} authorizeRecycle={recycle} title={`Otimização ${PROFILES.find((p) => p.id === profile)!.title}`} />
        </div>
      </Panel>
    </div>
  );
}
