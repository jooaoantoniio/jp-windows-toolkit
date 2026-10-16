import { useState, type FormEvent } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { ExternalLinkActions } from "../../components/feature/ExternalLinkActions";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import { ValidationList } from "../../components/feature/ValidationList";
import {
  ISO_OPTIONS_VERIFIED_ON,
  WINDOWS_ISO_SOURCES,
  type WindowsIsoId,
  type WindowsIsoSource,
} from "../../data/windowsIsos";
import type { LaunchResult } from "../../launchers/types";
import { useSessionState } from "../../lib/sessionState";
import { validateOfficialSource } from "../../lib/validation/officialSource";
import type { ValidationResult } from "../../lib/validation/types";
import { useLog } from "../../logging/LogProvider";
import "./formatacao.css";

/** Estado da abertura da página oficial. Nunca representa um download. */
export type OpenState =
  | { status: "idle" }
  | { status: "opening"; sourceId: WindowsIsoId }
  | { status: "opened"; sourceId: WindowsIsoId; at: string }
  | { status: "failed"; sourceId: WindowsIsoId; at: string; message: string };

/** Converte o resultado da abertura em estado da operação. */
export function openStateFromResult(sourceId: WindowsIsoId, result: LaunchResult, at = new Date()): OpenState {
  return result.ok
    ? { status: "opened", sourceId, at: at.toISOString() }
    : { status: "failed", sourceId, at: at.toISOString(), message: result.message };
}

const label = (s: WindowsIsoSource) => `${s.name} (${s.architecture})`;
const verifiedOn = new Date(`${ISO_OPTIONS_VERIFIED_ON}T12:00:00`).toLocaleDateString("pt-BR");

export function BaixarIsosPage() {
  const logger = useLog();
  const { feature } = useCurrentFeature();
  const prefix = `[${feature.code}]`;

  // Mantidos na sessão: ao voltar ao painel e reabrir a A1, as escolhas continuam.
  const [selectedId, setSelectedId] = useSessionState<WindowsIsoId>("a1.source", "win11-x64");
  const [archBySource, setArchBySource] = useSessionState<Partial<Record<WindowsIsoId, string>>>("a1.arch", {});
  const [openState, setOpenState] = useSessionState<OpenState>("a1.open", { status: "idle" });

  const source = WINDOWS_ISO_SOURCES.find((s) => s.id === selectedId) ?? WINDOWS_ISO_SOURCES[0];
  const arch = archBySource[source.id] ?? source.options.architectures[0];
  const urlValid = validateOfficialSource(source.url).valid;
  const state: OpenState = openState.status !== "idle" && openState.sourceId === source.id ? openState : { status: "idle" };

  const selectSource = (s: WindowsIsoSource) => {
    if (s.id === source.id) return;
    setSelectedId(s.id);
    logger.info(`${prefix} Sistema selecionado: ${label(s)}.`);
  };

  const selectArch = (a: string) => {
    if (a === arch) return;
    setArchBySource({ ...archBySource, [source.id]: a });
    logger.info(`${prefix} Arquitetura de referência para ${source.name}: ${a}.`);
  };

  return (
    <div className="stack">
      <Notice variant="safe" title="O JP Windows Toolkit não baixa nem hospeda imagens do Windows.">
        Os botões abrem as páginas oficiais da Microsoft no navegador. O download é iniciado e concluído por você, na
        própria página; o app não acompanha nem confirma downloads.
      </Notice>

      <Panel title="1. Sistema" icon="disk">
        <div className="iso-choices" role="radiogroup" aria-label="Sistema Windows">
          {WINDOWS_ISO_SOURCES.map((s) => {
            const active = s.id === source.id;
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`iso-choice${active ? " is-active" : ""}`}
                onClick={() => selectSource(s)}
              >
                <span className="iso-choice__title">
                  <strong>{s.name}</strong>
                  <Badge kind="neutral">{s.architecture}</Badge>
                </span>
                {s.support === "suportado" ? <Badge kind="ok">Suportado</Badge> : <Badge kind="warn">Suporte encerrado</Badge>}
                <span className="iso-choice__notes">{s.notes}</span>
              </button>
            );
          })}
        </div>
      </Panel>

      {source.support === "suporte-encerrado" && (
        <Notice variant="warn" title={`${source.name}: suporte padrão encerrado.`}>
          {source.notes} Prefira o Windows 11 em computadores compatíveis.
        </Notice>
      )}

      <Panel
        title="2. Opções da fonte oficial"
        icon="list"
        badge={<Badge kind="neutral" title="Conferido manualmente nas páginas da Microsoft">Conferido em {verifiedOn}</Badge>}
      >
        <div className="stack">
          <dl className="kv">
            <dt>Caminho</dt>
            <dd>{source.options.method}</dd>
            <dt>Versão / edição</dt>
            <dd>{source.options.edition}</dd>
            <dt>Arquitetura</dt>
            <dd>
              {source.options.architectures.length > 1 ? (
                <div className="iso-arch" role="radiogroup" aria-label="Arquitetura de referência">
                  {source.options.architectures.map((a) => (
                    <button
                      key={a}
                      type="button"
                      role="radio"
                      aria-checked={a === arch}
                      className={`iso-arch__opt${a === arch ? " is-active" : ""}`}
                      onClick={() => selectArch(a)}
                    >
                      {a}
                    </button>
                  ))}
                </div>
              ) : (
                arch
              )}
            </dd>
            <dt>Idioma</dt>
            <dd>{source.options.language}</dd>
          </dl>
          <p className="text-dim text-small" style={{ margin: 0 }}>
            As opções são definidas pela Microsoft e podem mudar; a página oficial é a referência final.
            {source.options.architectures.length > 1 && " A arquitetura marcada aqui é só uma referência: a escolha é feita na ferramenta oficial."}
          </p>
        </div>
      </Panel>

      <Panel title="3. Página oficial" icon="external">
        <div className="stack">
          <div className={`iso-origin mono${urlValid ? "" : " is-invalid"}`}>
            <Icon name={urlValid ? "checkCircle" : "xCircle"} size={14} />
            <span className="iso-origin__label">Origem:</span>
            <span className="iso-origin__url">{source.url}</span>
            {urlValid ? <Badge kind="ok">Domínio oficial</Badge> : <Badge kind="error">Endereço rejeitado</Badge>}
          </div>

          <div className="toolbar">
            <OpenStatus state={state} source={source} />
            <span className="toolbar__spacer" />
            <ExternalLinkActions
              url={source.url}
              name={label(source)}
              validate={validateOfficialSource}
              desktopLinkId={source.id}
              openLabel="Abrir página oficial"
              onOpenStart={() => setOpenState({ status: "opening", sourceId: source.id })}
              onOpenResult={(r) => setOpenState(openStateFromResult(source.id, r))}
            />
          </div>

          {state.status === "failed" && (
            <Notice variant="warn" title="Não foi possível abrir a página oficial.">
              {state.message} Você pode usar "Copiar link" e colar o endereço no navegador.
            </Notice>
          )}

          <div>
            <div className="field__label" style={{ marginBottom: 8 }}>
              Na página oficial
            </div>
            <ol className="doc-steps">
              {source.pageSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        </div>
      </Panel>

      <SourceValidator />
    </div>
  );
}

function OpenStatus({ state, source }: { state: OpenState; source: WindowsIsoSource }) {
  switch (state.status) {
    case "idle":
      return (
        <span className="iso-status">
          <Badge kind="neutral">Aguardando</Badge>
          <span className="text-dim text-small">Nenhuma página aberta para {label(source)} nesta sessão.</span>
        </span>
      );
    case "opening":
      return (
        <span className="iso-status">
          <Badge kind="pending">Abrindo…</Badge>
          <span className="text-dim text-small">Solicitando a abertura da página oficial.</span>
        </span>
      );
    case "opened":
      return (
        <span className="iso-status">
          <Badge kind="ok">Página aberta</Badge>
          <span className="text-dim text-small">
            Aberta às {new Date(state.at).toLocaleTimeString("pt-BR")}. O download não foi iniciado pelo app: conclua
            as etapas na página.
          </span>
        </span>
      );
    case "failed":
      return (
        <span className="iso-status">
          <Badge kind="error">Falha ao abrir</Badge>
          <span className="text-dim text-small">Tentativa às {new Date(state.at).toLocaleTimeString("pt-BR")}.</span>
        </span>
      );
  }
}

function SourceValidator() {
  const logger = useLog();
  const { feature } = useCurrentFeature();
  const [value, setValue] = useState("");
  const [result, setResult] = useState<ValidationResult | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const r = validateOfficialSource(value);
    setResult(r);
    if (r.valid) logger.success(`[${feature.code}] Endereço validado como fonte oficial da Microsoft (verificação local).`);
    else logger.warning(`[${feature.code}] Endereço rejeitado: não atende aos critérios de fonte oficial.`);
  };

  return (
    <Panel title="Validar endereço de origem" icon="shield" badge={<Badge kind="pending">Download desabilitado</Badge>}>
      <form className="stack" onSubmit={submit}>
        <p className="text-dim text-small" style={{ margin: 0 }}>
          Antes de qualquer download futuro, o endereço precisa ser HTTPS, de um domínio oficial da Microsoft, sem
          credenciais e na porta padrão. A verificação é feita localmente, sem acessar a internet.
        </p>
        <div className="field__row">
          <input
            className="input"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setResult(null);
            }}
            placeholder="https://www.microsoft.com/pt-br/software-download/windows11"
            spellCheck={false}
            autoComplete="off"
            aria-label="Endereço a validar"
          />
          <button type="submit" className="btn btn-primary">
            <Icon name="shield" size={15} />
            Validar
          </button>
        </div>

        {result && (
          <>
            <ValidationList result={result} />
            <div className="toolbar">
              {result.valid ? (
                <Badge kind="ok">Fonte oficial</Badge>
              ) : (
                <Badge kind="warn">Fonte não aceita</Badge>
              )}
              <span className="toolbar__spacer" />
              <PendingAction label="Baixar ISO" icon="download" reason="download direto não está habilitado nesta versão." />
            </div>
          </>
        )}
      </form>
    </Panel>
  );
}
