import { useMemo, useState } from "react";
import { Icon } from "../../components/common/Icon";
import { Badge } from "../../components/feature/Badge";
import { EmptyState } from "../../components/feature/EmptyState";
import { useCurrentFeature } from "../../components/feature/FeatureContext";
import { Notice } from "../../components/feature/Notice";
import { Panel } from "../../components/feature/Panel";
import { PendingAction } from "../../components/feature/PendingAction";
import { formatBytes } from "../../lib/format";
import { useSessionState } from "../../lib/sessionState";
import { useLog } from "../../logging/LogProvider";
import { listPrograms } from "../../programs/api";
import {
  buildProgramsReport,
  emptyHint,
  filterPrograms,
  formatInstallDate,
  loadPrograms,
  programsFileName,
  summarize,
  type CategoryFilter,
  type ProgramReadState,
  type SortKey,
} from "../../programs/inventory";
import type { ProgramInfo } from "../../programs/types";
import { copyReport, saveReport } from "../../system/reportApi";
import "../formatacao/formatacao.css";
import "./sistema.css";

const NA = <span className="text-dim">—</span>;

const SORTS: { id: SortKey; label: string }[] = [
  { id: "nome", label: "Nome" },
  { id: "data", label: "Mais recentes" },
  { id: "tamanho", label: "Maiores" },
];

export function ProgramasInstaladosPage() {
  const logger = useLog();
  const { feature, runtime } = useCurrentFeature();
  const prefix = `[${feature.code}]`;
  const desktop = runtime === "tauri";
  // A última leitura e os filtros ficam na sessão; nada é lido automaticamente ao abrir a tela.
  const [read, setRead] = useSessionState<ProgramReadState>("b3.read", { status: "never" });
  const [query, setQuery] = useSessionState("b3.query", "");
  const [category, setCategory] = useSessionState<CategoryFilter>("b3.category", "app");
  const [sort, setSort] = useSessionState<SortKey>("b3.sort", "nome");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      setRead(await loadPrograms(listPrograms, logger, prefix));
    } finally {
      setLoading(false);
    }
  };

  const report = read.status === "ok" ? read.report : null;
  const summary = useMemo(() => (report ? summarize(report.programs) : null), [report]);
  const rows = useMemo(() => (report ? filterPrograms(report.programs, { query, category, sort }) : []), [report, query, category, sort]);
  const countOf = (c: CategoryFilter) => (report ? filterPrograms(report.programs, { query: "", category: c, sort: "nome" }).length : null);

  const textOf = () =>
    report ? buildProgramsReport(rows, { category, query, readAtMs: report.readAtMs, computer: report.computer }) : "";

  const copy = async () => {
    const r = await copyReport(textOf());
    if (r.ok) logger.success(`${prefix} Lista de ${rows.length} item(ns) copiada para a área de transferência.`, { operation: feature.id });
    else logger.error(`${prefix} ${r.message}`, { operation: feature.id });
  };

  const save = async () => {
    if (!report) return;
    setSaving(true);
    const r = await saveReport(textOf(), programsFileName(report.computer, report.readAtMs));
    setSaving(false);
    if (r.status === "saved") logger.success(`${prefix} Lista salva em: ${r.path}`, { operation: feature.id });
    else if (r.status === "cancelled") logger.info(`${prefix} Salvamento cancelado.`, { operation: feature.id });
    else if (r.status === "error") logger.error(`${prefix} Não foi possível salvar a lista: ${r.message}`, { operation: feature.id });
    else logger.warning(`${prefix} ${r.message}`, { tag: "indisponivel" });
  };

  const FILTERS: { id: CategoryFilter; label: string }[] = [
    { id: "app", label: "Programas" },
    { id: "update", label: "Atualizações" },
    { id: "system", label: "Componentes do sistema" },
    { id: "todos", label: "Todos" },
  ];

  return (
    <div className="stack">
      <Notice variant="safe" title="Somente leitura.">
        A lista vem do registro do Windows (a mesma de "Programas e Recursos"). Nenhum programa é aberto, instalado,
        atualizado ou desinstalado, e não é preciso ser administrador. Aplicativos da Microsoft Store não aparecem aqui.
      </Notice>

      <Panel
        title="Programas instalados"
        icon="apps"
        badge={summary ? <Badge kind="real">{summary.byCategory.app} programa(s)</Badge> : <Badge kind="pending">Não lido</Badge>}
        actions={
          desktop ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refresh()} disabled={loading} aria-busy={loading}>
              <Icon name="refresh" size={13} />
              {loading ? "Lendo…" : report ? "Atualizar lista" : "Carregar lista"}
            </button>
          ) : (
            <PendingAction size="sm" icon="refresh" label="Carregar lista" reason="disponível apenas no aplicativo desktop." />
          )
        }
      >
        <div className="stack">
          {report && summary && (
            <p className="text-dim text-small" style={{ margin: 0 }}>
              Lido em {new Date(report.readAtMs).toLocaleString("pt-BR")} · {summary.byCategory.app} programa(s) ocupando cerca de{" "}
              {formatBytes(summary.appsBytes)}
              {summary.appsWithoutSize > 0 && ` (${summary.appsWithoutSize} sem tamanho informado)`}
              {report.skipped > 0 && ` · ${report.skipped} entrada(s) não puderam ser lidas`}
            </p>
          )}

          {read.status === "error" && (
            <Notice variant="warn" title="Não foi possível ler os programas instalados.">
              {read.message}
            </Notice>
          )}

          {report && (
            <div className="dev-filters">
              <div className="dev-chips" role="radiogroup" aria-label="Filtrar por categoria">
                {FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={category === f.id}
                    className={`dev-chip${category === f.id ? " is-active" : ""}`}
                    onClick={() => setCategory(f.id)}
                  >
                    {f.label}
                    <span className="dev-chip__count">{countOf(f.id)}</span>
                  </button>
                ))}
              </div>
              <div className="toolbar">
                <div className="search-input">
                  <Icon name="search" size={14} />
                  <input
                    className="input"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar por nome, fabricante ou versão"
                    aria-label="Buscar programas"
                  />
                </div>
                <div className="dev-chips" role="radiogroup" aria-label="Ordenar por">
                  {SORTS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      role="radio"
                      aria-checked={sort === s.id}
                      className={`dev-chip${sort === s.id ? " is-active" : ""}`}
                      onClick={() => setSort(s.id)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <ProgramTable rows={rows} report={!!report} loading={loading} desktop={desktop} hint={emptyHint(category, query)} />

          {report && (
            <div className="toolbar">
              <span className="text-dim text-small">
                {rows.length} de {summary!.total} item(ns) exibido(s). Copiar e salvar usam a lista exibida acima.
              </span>
              <span className="toolbar__spacer" />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copy()} disabled={rows.length === 0}>
                <Icon name="file" size={13} />
                Copiar lista
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={rows.length === 0 || saving}>
                <Icon name="download" size={13} />
                {saving ? "Aguardando…" : "Salvar como .txt"}
              </button>
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}

interface TableProps {
  rows: ProgramInfo[];
  report: boolean;
  loading: boolean;
  desktop: boolean;
  hint: { title: string; body: string };
}

function ProgramTable({ rows, report, loading, desktop, hint }: TableProps) {
  const empty = !report
    ? {
        title: loading ? "Lendo programas…" : "Lista não carregada",
        body: desktop ? 'Clique em "Carregar lista" para ler os programas instalados neste computador.' : "A leitura funciona apenas no aplicativo desktop.",
      }
    : hint;

  return (
    <div className="data-table-wrap">
      <table className="data-table dev-table">
        <thead>
          <tr>
            <th>Nome</th>
            <th>Versão</th>
            <th>Fabricante</th>
            <th>Instalado em</th>
            <th>Tamanho</th>
            <th>Origem</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr className="data-table__empty">
              <td colSpan={6}>
                <EmptyState icon="apps" title={empty.title}>
                  {empty.body}
                </EmptyState>
              </td>
            </tr>
          ) : (
            rows.map((p) => (
              <tr key={`${p.scope}|${p.bits}|${p.name}|${p.version}`}>
                <td>{p.name}</td>
                <td className="mono">{p.version ?? NA}</td>
                <td>{p.publisher ?? NA}</td>
                <td>{p.installDate ? formatInstallDate(p.installDate) : NA}</td>
                <td>{p.sizeBytes !== null ? formatBytes(p.sizeBytes) : NA}</td>
                <td className="text-dim">
                  {p.scope === "user" ? "Usuário atual" : "Todos os usuários"}
                  {p.bits ? ` · ${p.bits} bits` : ""}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
