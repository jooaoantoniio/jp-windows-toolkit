import { useState } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { EmptyState } from "../../components/feature/EmptyState";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import { readDiskHealth } from "../../health/api";
import { HEALTH_STATUS, type DiskHealthStatus } from "../../health/assess";
import { readDisks, type ReadState } from "../../health/reader";
import type { DiskHealth } from "../../health/types";
import { useSessionState } from "../../lib/sessionState";
import { useLog } from "../../logging/LogProvider";
import { DiskCard } from "./DiskCard";
import "./formatacao.css";

/**
 * Disco FICTÍCIO usado só para visualizar o layout. É exibido com o selo "Exemplo · dados fictícios"
 * e nunca recebe avaliação de saúde.
 */
const EXAMPLE_DISK: DiskHealth = {
  number: 9,
  model: "Disco de exemplo",
  vendor: "Fabricante fictício",
  sizeBytes: 512_110_190_592,
  bus: "SATA",
  mediaType: "SSD",
  removable: false,
  smart: {
    status: "available",
    source: "ata-smart",
    predictFailure: false,
    metrics: {
      temperatureC: 38,
      powerOnHours: 1250,
      powerCycles: 310,
      reallocatedSectors: 0,
      pendingSectors: null,
      uncorrectableSectors: null,
      reportedUncorrectable: 0,
      crcErrors: 0,
      mediaErrors: null,
      unsafeShutdowns: null,
      percentageUsed: null,
      availableSpare: null,
      criticalWarning: null,
    },
    attributes: [],
    detail: null,
    errorCode: null,
  },
};

const STATUS_ORDER: DiskHealthStatus[] = ["nao-verificado", "sem-alerta", "atencao", "critico", "nao-suportado", "sem-permissao", "erro"];

export function SaudeHdPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  // A última leitura fica guardada na sessão (volta ao sair e entrar na tela); nada é lido automaticamente.
  // "Lendo" fica só no componente: sair da tela durante a leitura não deixa a sessão presa em "carregando".
  const [read, setRead] = useSessionState<ReadState>("a6.read", { status: "never" });
  const [loading, setLoading] = useState(false);
  const [showExample, setShowExample] = useState(false);

  const readNow = async () => {
    setLoading(true);
    try {
      setRead(await readDisks(readDiskHealth, logger, prefix));
    } finally {
      setLoading(false);
    }
  };

  const disks = read.status === "ok" ? read.report.disks : [];
  const withSmart = disks.filter((d) => d.smart.status === "available").length;
  const needsAdmin = disks.some((d) => d.smart.status === "needsAdmin");

  return (
    <div className="stack">
      <Notice variant="safe" title="Somente leitura.">
        "Ler discos" faz apenas consultas ao Windows: nada é gravado, nenhum teste de superfície, reparo ou CHKDSK é
        executado. O estado de saúde só é mostrado com dados realmente informados pelo disco; esta tela nunca afirma que
        um disco está saudável.
      </Notice>

      <Panel
        title="Discos detectados"
        icon="disk"
        badge={read.status === "ok" ? <Badge kind="real">{withSmart} com S.M.A.R.T. lido</Badge> : <Badge kind="pending">Não lido</Badge>}
        actions={
          desktop ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void readNow()} disabled={loading} aria-busy={loading}>
              <Icon name="search" size={13} />
              {loading ? "Lendo…" : read.status === "ok" ? "Ler novamente" : "Ler discos"}
            </button>
          ) : (
            <PendingAction size="sm" icon="search" label="Ler discos" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        {read.status === "ok" ? (
          <div className="stack">
            <p className="text-dim text-small" style={{ margin: 0 }}>
              Lido em {new Date(read.report.readAtMs).toLocaleString("pt-BR")} ·{" "}
              {read.report.elevated === null
                ? "privilégios não identificados"
                : read.report.elevated
                  ? "app executado como administrador"
                  : "app sem privilégios de administrador"}
            </p>
            {needsAdmin && (
              <Notice variant="warn" title="Algumas consultas exigem administrador.">
                O Windows negou a leitura em pelo menos um disco. O app não solicita elevação nesta versão; esses discos
                aparecem como "Requer administrador", sem valores.
              </Notice>
            )}
            {disks.length === 0 ? (
              <EmptyState icon="disk" title="Nenhum disco físico encontrado">
                O Windows não informou discos que possam ser consultados.
              </EmptyState>
            ) : (
              disks.map((d) => <DiskCard key={d.number} disk={d} />)
            )}
          </div>
        ) : read.status === "error" ? (
          <Notice variant="warn" title="Não foi possível ler os discos.">
            {read.message}
          </Notice>
        ) : (
          <EmptyState icon="disk" title={loading ? "Lendo discos…" : read.status === "unavailable" ? "Indisponível" : "Nenhum disco lido"}>
            {loading
              ? "Consultando os discos (somente leitura)."
              : desktop
                ? 'Clique em "Ler discos" para consultar os discos deste computador.'
                : "A leitura de discos funciona apenas no aplicativo desktop."}
          </EmptyState>
        )}
      </Panel>

      <div className="grid-2">
        <Panel title="Legenda de estados" icon="list">
          <ul className="legend-list">
            {STATUS_ORDER.map((s) => (
              <li key={s}>
                <Badge kind={HEALTH_STATUS[s].kind}>{HEALTH_STATUS[s].label}</Badge>
                <span>{HEALTH_STATUS[s].detail}</span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Exemplo de interface" icon="monitor" badge={<Badge kind="example">Fictício</Badge>}>
          <div className="stack">
            <p className="text-dim text-small" style={{ margin: 0 }}>
              Mostra como um disco é exibido. Os valores são inventados, marcados como exemplo e não recebem avaliação.
            </p>
            <label className="check-label">
              <input
                type="checkbox"
                className="checkbox"
                checked={showExample}
                onChange={(e) => setShowExample(e.target.checked)}
              />
              Mostrar exemplo de interface
            </label>
          </div>
        </Panel>
      </div>

      {showExample && <DiskCard disk={EXAMPLE_DISK} example />}
    </div>
  );
}
