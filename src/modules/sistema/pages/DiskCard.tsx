import { Icon, type IconName } from "../../../core/components/common/Icon";
import { Badge } from "../../../core/components/feature/Badge";
import { assessDisk, HEALTH_STATUS } from "../../../core/services/health/assess";
import type { DiskHealth, HealthMetrics } from "../../../core/services/health/types";
import { formatGiB } from "../../../core/lib/format";

const n = (v: number) => v.toLocaleString("pt-BR");

/** Indicadores exibidos por origem dos dados. */
type Metric = { key: keyof HealthMetrics; label: string; icon: IconName; format: (v: number) => string };
const ATA_METRICS: Metric[] = [
  { key: "temperatureC", label: "Temperatura", icon: "thermometer", format: (v) => `${v} °C` },
  { key: "powerOnHours", label: "Horas ligado", icon: "clock", format: (v) => `${n(v)} h` },
  { key: "powerCycles", label: "Ciclos de liga/desliga", icon: "power", format: n },
  { key: "reallocatedSectors", label: "Setores realocados", icon: "alert", format: n },
  { key: "pendingSectors", label: "Setores pendentes", icon: "alert", format: n },
  { key: "uncorrectableSectors", label: "Setores incorrigíveis", icon: "alert", format: n },
  { key: "reportedUncorrectable", label: "Erros incorrigíveis", icon: "alert", format: n },
  { key: "crcErrors", label: "Erros de CRC (cabo/porta)", icon: "alert", format: n },
];
const NVME_METRICS: Metric[] = [
  { key: "temperatureC", label: "Temperatura", icon: "thermometer", format: (v) => `${v} °C` },
  { key: "powerOnHours", label: "Horas ligado", icon: "clock", format: (v) => `${n(v)} h` },
  { key: "powerCycles", label: "Ciclos de liga/desliga", icon: "power", format: n },
  { key: "percentageUsed", label: "Vida útil consumida", icon: "gauge", format: (v) => `${v}%` },
  { key: "availableSpare", label: "Reserva disponível", icon: "gauge", format: (v) => `${v}%` },
  { key: "mediaErrors", label: "Erros de mídia", icon: "alert", format: n },
  { key: "unsafeShutdowns", label: "Desligamentos inseguros", icon: "power", format: n },
  { key: "criticalWarning", label: "Aviso crítico", icon: "alert", format: (v) => (v === 0 ? "Nenhum" : `Código ${v}`) },
];

const MEDIA_LABEL: Record<DiskHealth["mediaType"], string> = { HDD: "HDD", SSD: "SSD", Desconhecido: "Tipo não identificado" };

/** Valor real, ou "Não informado" — nunca 0 no lugar de um dado ausente. */
function metricText(m: Metric, metrics: HealthMetrics): string | null {
  const v = metrics[m.key];
  return v === null ? null : m.format(v);
}

export function DiskCard({ disk, example = false }: { disk: DiskHealth; example?: boolean }) {
  const a = assessDisk(disk);
  const status = HEALTH_STATUS[a.status];
  const s = disk.smart;
  const metrics = s.source === "nvme-log" ? NVME_METRICS : ATA_METRICS;
  const subtitle = [`Disco ${disk.number}`, MEDIA_LABEL[disk.mediaType], disk.bus ?? "Barramento não informado", formatGiB(disk.sizeBytes)];

  return (
    <article className={`disk-card${example ? " is-example" : ""}`}>
      <header className="disk-card__head">
        <Icon name={disk.bus === "USB" ? "usb" : "disk"} size={20} />
        <div className="disk-card__title">
          <strong>{disk.model ?? "Modelo não informado"}</strong>
          <span className="disk-card__sub">
            {subtitle.join(" · ")} · Fabricante: {disk.vendor ?? <span className="disk-card__na">não informado</span>}
          </span>
        </div>
        {example ? (
          <Badge kind="example" title="Dados fictícios, apenas para visualizar a interface">
            Exemplo · dados fictícios
          </Badge>
        ) : (
          <Badge kind="real" title="Lido deste computador agora">
            Dado real
          </Badge>
        )}
        {/* O exemplo nunca recebe avaliação: nem um disco fictício é dado como saudável. */}
        {example ? (
          <Badge kind="pending">Sem avaliação</Badge>
        ) : (
          <Badge kind={status.kind} title={status.detail}>
            {status.label}
          </Badge>
        )}
      </header>

      {s.status === "available" ? (
        <>
          <dl className="disk-card__metrics">
            {metrics.map((m) => {
              const text = metricText(m, s.metrics);
              return (
                <div key={m.key}>
                  <dt>
                    <Icon name={m.icon} size={13} /> {m.label}
                  </dt>
                  <dd>{text ?? <span className="disk-card__na" title="O disco não informa este dado">Não informado</span>}</dd>
                </div>
              );
            })}
          </dl>
          <div className="disk-card__foot">
            <p className="disk-card__source">
              Fonte: {s.source === "nvme-log" ? "log de saúde NVMe" : "tabela S.M.A.R.T. (ATA)"}
              {s.predictFailure !== null && ` · Falha prevista pelo disco: ${s.predictFailure ? "SIM" : "não"}`}
            </p>
            {!example && a.reasons.length > 0 && (
              <ul className="disk-card__notes is-reason">
                {a.reasons.map((r) => (
                  <li key={r}>
                    <Icon name="alertCircle" size={13} />
                    {r}
                  </li>
                ))}
              </ul>
            )}
            {a.missing.length > 0 && (
              <p className="disk-card__source">
                Não informados por este disco: {a.missing.join(", ")}. Isso é comum em SSDs e não indica defeito.
              </p>
            )}
            {s.attributes.length > 0 && (
              <details className="disk-card__attrs">
                <summary>Atributos S.M.A.R.T. brutos ({s.attributes.length})</summary>
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Atributo</th>
                        <th>Atual</th>
                        <th>Pior</th>
                        <th>Valor bruto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.attributes.map((t) => (
                        <tr key={t.id}>
                          <td className="mono">{t.id}</td>
                          <td>{t.name ?? <span className="disk-card__na">Específico do fabricante</span>}</td>
                          <td>{t.current}</td>
                          <td>{t.worst}</td>
                          <td className="mono">{n(t.raw)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="disk-card__source">
                  Os significados e limites dos atributos variam por fabricante. Os limites de falha não são lidos nesta versão.
                </p>
              </details>
            )}
          </div>
        </>
      ) : (
        <div className="disk-card__foot">
          <p className="disk-card__unavailable">
            {s.detail}
            {s.errorCode !== null && <span className="mono"> (código {s.errorCode})</span>}
          </p>
          <p className="disk-card__source">Nenhum valor S.M.A.R.T. é exibido para este disco.</p>
        </div>
      )}
    </article>
  );
}
