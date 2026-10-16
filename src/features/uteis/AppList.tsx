import { useState } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { ExternalLinkActions } from "../../components/feature/ExternalLinkActions";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import { Panel } from "../../components/feature/Panel";
import { installStateLabel } from "../../apps/labels";
import type { AppDetection, DetectionResult, DetectionSource } from "../../apps/types";
import { useAppDetection } from "../../apps/useAppDetection";
import { APP_CATALOG, validateAppLink, type ThirdPartyApp } from "../../data/appCatalog";

/** Selo do estado de instalação. Sem verificação, sempre "Não verificado"; demonstração, sempre "exemplo". */
export function AppStatusBadge({ detection, source }: { detection: AppDetection | undefined; source: DetectionSource }) {
  const meta = installStateLabel(detection?.state ?? "nao-verificado", source);
  return (
    <span className="app-status">
      <Badge kind={meta.kind}>{meta.label}</Badge>
      {source === "demo" && detection && <Badge kind="example">Demo</Badge>}
    </span>
  );
}

function DetectionSourceBadge({ result }: { result: DetectionResult | null }) {
  if (!result) return <Badge kind="neutral">Verificando</Badge>;
  if (result.source === "demo") return <Badge kind="example">Demonstração · estados fictícios</Badge>;
  if (result.source === "real") return <Badge kind="real">Verificado no sistema</Badge>;
  return <Badge kind="pending">Detecção não implementada</Badge>;
}

interface AppListProps {
  appIds: string[];
  /** Permite marcar programas (ex.: Pack Apps). */
  selectable?: boolean;
}

/** Lista de programas com estado de instalação e link para a página oficial. */
export function AppList({ appIds, selectable = false }: AppListProps) {
  const { feature } = useCurrentFeature();
  const { result, loading, refresh, demo, setDemo } = useAppDetection(appIds, `[${feature.code}]`);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(appIds));
  const apps = appIds.map((id) => APP_CATALOG[id]).filter((a): a is ThirdPartyApp => Boolean(a));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Panel title={apps.length > 1 ? "Programas" : "Programa"} icon="package" badge={<DetectionSourceBadge result={result} />}>
      <div className="stack">
        <div className="toolbar">
          <span className="text-dim text-small">
            {result ? `Verificado às ${new Date(result.checkedAt).toLocaleTimeString("pt-BR")}` : "Verificando…"}
          </span>
          <span className="toolbar__spacer" />
          <label className="check-label">
            <input type="checkbox" className="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} />
            Mostrar dados de demonstração
          </label>
          <button type="button" className="btn btn-ghost btn-sm" onClick={refresh} disabled={loading}>
            <Icon name="refresh" size={13} />
            {loading ? "Verificando…" : "Atualizar"}
          </button>
        </div>

        <ul className="app-list">
          {apps.map((app) => {
            const detection = result?.apps[app.id];
            return (
              <li key={app.id} className={`app-row${demo ? " is-demo" : ""}`}>
                {selectable && (
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={selected.has(app.id)}
                    onChange={() => toggle(app.id)}
                    aria-label={`Selecionar ${app.name}`}
                  />
                )}
                <div className="app-row__main">
                  <div className="app-row__title">
                    <strong>{app.name}</strong>
                    <span className="app-row__publisher">{app.publisher}</span>
                  </div>
                  <div className="app-row__meta">
                    <AppStatusBadge detection={detection} source={result?.source ?? "none"} />
                    {detection?.version && <span className="mono text-small">v{detection.version}</span>}
                  </div>
                  <div className="app-row__license">Licença: {app.license}</div>
                  <div className="app-row__url mono">{app.officialUrl}</div>
                </div>
                <ExternalLinkActions
                  url={app.officialUrl}
                  name={app.name}
                  validate={(url) => validateAppLink(app, url)}
                  desktopLinkId={app.id}
                />
              </li>
            );
          })}
        </ul>

        {selectable && (
          <p className="text-dim text-small" style={{ margin: 0 }}>
            {selected.size} de {apps.length} selecionados para uma instalação futura. Nada é instalado nesta versão.
          </p>
        )}
      </div>
    </Panel>
  );
}
