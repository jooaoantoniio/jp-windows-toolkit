import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { Notice } from "../../components/feature/Notice";
import type { SystemSnapshot } from "../../system/types";
import { CATEGORY_COUNT, countAvailable } from "../../system/useSystemSnapshot";

/** Selo indicando de onde vêm os dados (real, demonstração, sem integração). */
export function SourceBadge({ snapshot }: { snapshot: SystemSnapshot | null }) {
  if (!snapshot) return <Badge kind="neutral">Coletando</Badge>;
  if (snapshot.source === "demo") return <Badge kind="example">Demonstração · dados fictícios</Badge>;
  if (snapshot.source === "real") return <Badge kind="real">Dados reais</Badge>;
  return <Badge kind="pending">Sem integração</Badge>;
}

/** Aviso destacado para dados fictícios ou ausência de integração. */
export function SourceNotice({ snapshot }: { snapshot: SystemSnapshot | null }) {
  if (snapshot?.source === "demo") {
    return (
      <Notice variant="warn" title="DADOS DE DEMONSTRAÇÃO: os valores abaixo são fictícios.">
        Eles servem apenas para visualizar a interface e não descrevem este computador.
      </Notice>
    );
  }
  if (snapshot?.source === "none") {
    return (
      <Notice variant="info" title="Nenhuma informação do computador foi lida.">
        A leitura do sistema só funciona no aplicativo desktop. No navegador, as categorias aparecem como
        indisponíveis.
      </Notice>
    );
  }
  return null;
}

interface SnapshotToolbarProps {
  snapshot: SystemSnapshot | null;
  loading: boolean;
  demo: boolean;
  onDemoChange: (on: boolean) => void;
  onRefresh: () => void;
  /** Mostra a contagem de categorias disponíveis (padrão: sim). */
  showCount?: boolean;
}

/** Barra com origem dos dados, horário da coleta, alternância de demonstração e "Atualizar". */
export function SnapshotToolbar({ snapshot, loading, demo, onDemoChange, onRefresh, showCount = true }: SnapshotToolbarProps) {
  return (
    <div className="toolbar sys-toolbar">
      <SourceBadge snapshot={snapshot} />
      {snapshot && (
        <span className="sys-toolbar__meta">
          {showCount && `${countAvailable(snapshot)}/${CATEGORY_COUNT} categorias · `}
          {new Date(snapshot.collectedAt).toLocaleTimeString("pt-BR")}
        </span>
      )}
      <span className="toolbar__spacer" />
      <label className="check-label">
        <input type="checkbox" className="checkbox" checked={demo} onChange={(e) => onDemoChange(e.target.checked)} />
        Mostrar dados de demonstração
      </label>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onRefresh} disabled={loading}>
        <Icon name="refresh" size={13} />
        {loading ? "Coletando…" : "Atualizar"}
      </button>
    </div>
  );
}
