import { useState, type ComponentType } from "react";
import { Badge } from "../../components/feature/Badge";
import { DestinationField } from "../../components/feature/DestinationField";
import { Panel } from "../../components/feature/Panel";
import { batteryHealth } from "../../lib/battery";
import { formatPercent } from "../../lib/format";
import { NetworkCategory } from "../sistema/NetworkCategory";
import { SnapshotToolbar, SourceNotice } from "../sistema/SnapshotStatus";
import { useSnapshotPage } from "../sistema/useSnapshotPage";
import "../sistema/sistema.css";

/* ---------- Bateria Info ---------- */

/** Valores lidos do relatório oficial. `null` = não lido (nenhum relatório foi gerado). */
interface BatteryReading {
  designMWh: number | null;
  fullChargeMWh: number | null;
  cycleCount: number | null;
}

const NOT_READ: BatteryReading = { designMWh: null, fullChargeMWh: null, cycleCount: null };

function mWh(v: number | null) {
  return v === null ? <Badge kind="pending">Não lido</Badge> : <span>{v.toLocaleString("pt-BR")} mWh</span>;
}

function BateriaPreview() {
  // Sem integração, nada é lido: todos os campos ficam "Não lido".
  const reading = NOT_READ;
  const health = batteryHealth(reading.designMWh, reading.fullChargeMWh);
  const [destination, setDestination] = useState("");

  return (
    <div className="grid-2">
      <Panel title="Leituras do relatório" icon="battery" badge={<Badge kind="pending">Nenhum relatório gerado</Badge>}>
        <dl className="kv">
          <dt>Capacidade de projeto</dt>
          <dd>{mWh(reading.designMWh)}</dd>
          <dt>Capacidade total atual</dt>
          <dd>{mWh(reading.fullChargeMWh)}</dd>
          <dt>Saúde</dt>
          <dd>{health ? formatPercent(health.ratio) : <Badge kind="pending">Não calculada</Badge>}</dd>
          <dt>Desgaste</dt>
          <dd>{health ? formatPercent(health.wear) : <Badge kind="pending">Não calculado</Badge>}</dd>
          <dt>Ciclos</dt>
          <dd>{reading.cycleCount === null ? <Badge kind="pending">Não lido</Badge> : reading.cycleCount}</dd>
        </dl>
        <p className="text-dim text-small" style={{ margin: "12px 0 0" }}>
          Saúde = capacidade total atual ÷ capacidade de projeto. Só é calculada com os dois valores lidos do relatório.
        </p>
      </Panel>

      <Panel title="Destino do relatório" icon="folder">
        <DestinationField value={destination} onChange={setDestination} label="Pasta para o relatório HTML" />
      </Panel>
    </div>
  );
}

/* ---------- Driver Rede Off ---------- */
function DriverRedeOffPreview() {
  const { snapshot, loading, refresh, demo, setDemo } = useSnapshotPage("Leitura dos adaptadores de rede");
  const [destination, setDestination] = useState("");

  return (
    <>
      <Panel title="Adaptadores de rede" icon="network">
        <div className="stack">
          <SourceNotice snapshot={snapshot} />
          <SnapshotToolbar
            snapshot={snapshot}
            loading={loading}
            demo={demo}
            onDemoChange={setDemo}
            onRefresh={refresh}
            showCount={false}
          />
          <div className="sys-grid">
            <NetworkCategory reading={snapshot?.network} demo={demo} />
          </div>
          <p className="text-dim text-small" style={{ margin: 0 }}>
            O driver usado por cada adaptador (pacote .inf e versão) será exibido quando a leitura for implementada.
          </p>
        </div>
      </Panel>

      <Panel title="Destino do backup" icon="usb">
        <DestinationField value={destination} onChange={setDestination} label="Pasta no pendrive ou disco externo" />
      </Panel>
    </>
  );
}

/** Prévia específica de recursos do Windows, pelo `id` do cartão. */
export const UTILITY_PREVIEWS: Partial<Record<string, ComponentType>> = {
  "bateria-info": BateriaPreview,
  "driver-rede-off": DriverRedeOffPreview,
};
