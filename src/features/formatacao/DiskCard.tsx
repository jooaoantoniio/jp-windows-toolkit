import { Icon } from "../../components/common/Icon";
import { Badge, type BadgeKind } from "../../components/feature/Badge";

export type DiskHealthStatus = "nao-verificado" | "ok" | "atencao" | "critico";

/** Formato dos dados de disco que o backend fornecerá no futuro. */
export interface DiskInfo {
  id: string;
  model: string;
  mediaType: "HDD" | "SSD SATA" | "SSD NVMe" | "Desconhecido";
  capacity: string;
  bus: string;
  temperatureC: number | null;
  powerOnHours: number | null;
  reallocatedSectors: number | null;
  status: DiskHealthStatus;
  /** `real` = lido do sistema; `exemplo` = dado fictício para visualizar a interface. */
  source: "real" | "exemplo";
}

export const HEALTH_STATUS: Record<DiskHealthStatus, { label: string; kind: BadgeKind; detail: string }> = {
  "nao-verificado": {
    label: "Não verificado",
    kind: "pending",
    detail: "Nenhuma leitura S.M.A.R.T. foi feita. Nenhuma conclusão sobre a saúde do disco.",
  },
  ok: { label: "OK", kind: "ok", detail: "Leitura real sem atributos críticos fora do limite." },
  atencao: { label: "Atenção", kind: "warn", detail: "Atributos indicam desgaste ou setores realocados/pendentes." },
  critico: { label: "Crítico", kind: "error", detail: "Falha prevista pelo S.M.A.R.T. Faça backup imediatamente." },
};

const fmt = (v: number | null, suffix: string) => (v === null ? "—" : `${v.toLocaleString("pt-BR")} ${suffix}`);

export function DiskCard({ disk }: { disk: DiskInfo }) {
  const status = HEALTH_STATUS[disk.status];
  const example = disk.source === "exemplo";

  return (
    <article className={`disk-card${example ? " is-example" : ""}`}>
      <header className="disk-card__head">
        <Icon name="disk" size={20} />
        <div className="disk-card__title">
          <strong>{disk.model}</strong>
          <span className="mono">
            {disk.mediaType} · {disk.capacity} · {disk.bus}
          </span>
        </div>
        {example ? (
          <Badge kind="example" title="Dados fictícios, apenas para visualizar a interface">
            Exemplo · dados fictícios
          </Badge>
        ) : (
          <Badge kind="real">Dado real</Badge>
        )}
      </header>

      <dl className="disk-card__metrics">
        <div>
          <dt>
            <Icon name="thermometer" size={13} /> Temperatura
          </dt>
          <dd>{fmt(disk.temperatureC, "°C")}</dd>
        </div>
        <div>
          <dt>
            <Icon name="clock" size={13} /> Horas ligado
          </dt>
          <dd>{fmt(disk.powerOnHours, "h")}</dd>
        </div>
        <div>
          <dt>
            <Icon name="alert" size={13} /> Setores realocados
          </dt>
          <dd>{fmt(disk.reallocatedSectors, "")}</dd>
        </div>
        <div>
          <dt>
            <Icon name="gauge" size={13} /> Estado
          </dt>
          <dd>
            <Badge kind={status.kind}>{status.label}</Badge>
          </dd>
        </div>
      </dl>
    </article>
  );
}
