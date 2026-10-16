import { useState } from "react";
import { Badge } from "../../components/feature/Badge";
import { EmptyState } from "../../components/feature/EmptyState";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import { DiskCard, HEALTH_STATUS, type DiskHealthStatus, type DiskInfo } from "./DiskCard";
import "./formatacao.css";

/**
 * Disco FICTÍCIO usado só para visualizar o layout.
 * O estado é "não verificado" de propósito: nem um exemplo afirma que um disco está saudável.
 */
const EXAMPLE_DISK: DiskInfo = {
  id: "exemplo-0",
  model: "Disco de exemplo",
  mediaType: "SSD NVMe",
  capacity: "512 GB",
  bus: "PCIe",
  temperatureC: 38,
  powerOnHours: 1250,
  reallocatedSectors: 0,
  status: "nao-verificado",
  source: "exemplo",
};

const STATUS_ORDER: DiskHealthStatus[] = ["nao-verificado", "ok", "atencao", "critico"];

export function SaudeHdPage() {
  // Somente dados reais entram nesta lista (vazia até a integração).
  const [realDisks] = useState<DiskInfo[]>([]);
  const [showExample, setShowExample] = useState(false);

  return (
    <div className="stack">
      <Notice variant="info" title="Nenhum disco foi verificado.">
        O estado de saúde só será exibido após uma leitura real do S.M.A.R.T. Esta tela nunca presume que um disco
        está saudável.
      </Notice>

      <Panel
        title="Discos detectados"
        icon="disk"
        badge={<Badge kind={realDisks.length ? "real" : "pending"}>{realDisks.length} com dados reais</Badge>}
        actions={
          <PendingAction size="sm" icon="search" label="Ler discos" reason="leitura S.M.A.R.T. ainda não implementada." />
        }
      >
        {realDisks.length === 0 ? (
          <EmptyState icon="disk" title="Nenhum disco lido">
            A leitura de discos e atributos S.M.A.R.T. ainda não foi implementada. Nenhuma informação abaixo descreve
            os discos deste computador.
          </EmptyState>
        ) : (
          <div className="stack">
            {realDisks.map((d) => (
              <DiskCard key={d.id} disk={d} />
            ))}
          </div>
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
              Mostra como um disco será exibido. Os valores são inventados e marcados como exemplo.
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

      {showExample && <DiskCard disk={EXAMPLE_DISK} />}
    </div>
  );
}
