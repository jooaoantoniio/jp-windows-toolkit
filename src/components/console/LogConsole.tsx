import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatLogLine, LOG_LEVEL_ORDER, LOG_LEVELS } from "../../logging/levels";
import type { LogEntry, LogLevel } from "../../types";
import { Icon } from "../common/Icon";
import { LogLine } from "./LogLine";
import "./LogConsole.css";

export type StatusTone = "ok" | "warn" | "error" | "neutral";

export interface StatusItem {
  label: string;
  value: string;
  tone?: StatusTone;
}

interface LogConsoleProps {
  entries: LogEntry[];
  /** Itens exibidos na barra de status (estado do app, painel, ambiente...). */
  status?: StatusItem[];
  collapsed?: boolean;
  onToggle?: () => void;
  /** Limpa apenas a lista exibida. */
  onClear: () => void;
  /** Chamado após tentar copiar os eventos exibidos. */
  onCopy?: (count: number, ok: boolean) => void;
  title?: string;
}

/** Distância (px) do fim da lista em que ainda consideramos "no final". */
const BOTTOM_THRESHOLD = 24;

export function LogConsole({
  entries,
  status = [],
  collapsed = false,
  onToggle,
  onClear,
  onCopy,
  title = "CONSOLE",
}: LogConsoleProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState<Set<LogLevel>>(() => new Set());
  const [following, setFollowing] = useState(true);
  const [unseen, setUnseen] = useState(0);
  const lastSeenId = useRef(0);

  const counts = useMemo(() => {
    const c: Record<LogLevel, number> = { info: 0, success: 0, warning: 0, error: 0 };
    for (const e of entries) c[e.level]++;
    return c;
  }, [entries]);

  const visible = useMemo(
    () => (hidden.size === 0 ? entries : entries.filter((e) => !hidden.has(e.level))),
    [entries, hidden],
  );

  const scrollToEnd = useCallback(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    setFollowing(true);
    setUnseen(0);
  }, []);

  // Acompanha o fim da lista, a menos que o usuário tenha rolado para cima.
  useLayoutEffect(() => {
    const newest = visible.length ? visible[visible.length - 1].id : 0;
    if (collapsed) {
      // Ao reabrir, o console volta a mostrar o fim da lista.
      setFollowing(true);
      setUnseen(0);
      lastSeenId.current = newest;
    } else if (following) {
      const el = bodyRef.current;
      if (el) el.scrollTop = el.scrollHeight;
      lastSeenId.current = newest;
    } else if (newest > lastSeenId.current) {
      setUnseen(visible.filter((e) => e.id > lastSeenId.current).length);
    }
  }, [visible, following, collapsed]);

  const onScroll = () => {
    const el = bodyRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_THRESHOLD;
    if (atBottom !== following) setFollowing(atBottom);
    if (atBottom) setUnseen(0);
  };

  const toggleLevel = (level: LogLevel) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(level)) next.delete(level);
      else next.add(level);
      return next;
    });

  const copyVisible = async () => {
    const count = visible.length;
    try {
      await navigator.clipboard.writeText(visible.map(formatLogLine).join("\n"));
      onCopy?.(count, true);
    } catch {
      onCopy?.(count, false);
    }
  };

  return (
    <section className={`log-console${collapsed ? " is-collapsed" : ""}`} aria-label="Console de logs">
      <header className="log-console__bar">
        <button
          type="button"
          className="log-console__title"
          onClick={onToggle}
          disabled={!onToggle}
          aria-expanded={!collapsed}
          title={collapsed ? "Expandir console" : "Recolher console"}
        >
          <Icon name={collapsed ? "chevronUp" : "chevronDown"} size={14} />
          {title}
          <span className="log-console__count">{entries.length}</span>
        </button>

        {!collapsed && (
          <div className="log-console__filters" role="group" aria-label="Filtrar por nível">
            {LOG_LEVEL_ORDER.map((level) => {
              const active = !hidden.has(level);
              return (
                <button
                  key={level}
                  type="button"
                  className={`log-filter level-${level}${active ? " is-active" : ""}`}
                  aria-pressed={active}
                  title={`${active ? "Ocultar" : "Mostrar"} ${LOG_LEVELS[level].label.toLowerCase()}`}
                  onClick={() => toggleLevel(level)}
                >
                  {LOG_LEVELS[level].short}
                  <span className="log-filter__count">{counts[level]}</span>
                </button>
              );
            })}
          </div>
        )}

        <ul className="log-console__status" aria-label="Estado do aplicativo">
          {status.map((item) => (
            <li key={item.label} className={`tone-${item.tone ?? "neutral"}`}>
              <span className="log-console__status-label">{item.label}</span>
              <span className="log-console__status-value">{item.value}</span>
            </li>
          ))}
        </ul>

        <div className="log-console__actions">
          <button type="button" onClick={copyVisible} title="Copiar eventos exibidos" aria-label="Copiar eventos exibidos">
            <Icon name="copy" size={14} />
          </button>
          <button
            type="button"
            onClick={onClear}
            title="Limpar console (apenas a lista exibida; não altera arquivos do Windows)"
            aria-label="Limpar console"
          >
            <Icon name="trash" size={14} />
          </button>
        </div>
      </header>

      {!collapsed && (
        <div className="log-console__viewport">
          <div ref={bodyRef} className="log-console__body mono" role="log" aria-live="polite" onScroll={onScroll}>
            {visible.length === 0 ? (
              <div className="log-console__empty">
                {entries.length === 0 ? "Nenhum evento registrado." : "Nenhum evento para os filtros selecionados."}
              </div>
            ) : (
              visible.map((entry) => <LogLine key={entry.id} entry={entry} />)
            )}
          </div>

          {!following && (
            <button type="button" className="log-console__jump" onClick={scrollToEnd}>
              <Icon name="chevronDown" size={13} />
              {unseen > 0 ? `${unseen} novo${unseen > 1 ? "s" : ""}` : "Ir para o fim"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
