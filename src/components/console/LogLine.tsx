import { memo } from "react";
import { formatLogTime, LOG_LEVELS, LOG_TAGS } from "../../logging/levels";
import type { LogEntry } from "../../types";

interface LogLineProps {
  entry: LogEntry;
}

/** Uma linha do console. O nível aparece como texto, e não apenas como cor. */
export const LogLine = memo(function LogLine({ entry }: LogLineProps) {
  return (
    <div className={`log-line level-${entry.level}`}>
      <time className="log-line__time" dateTime={entry.time.toISOString()}>
        {formatLogTime(entry.time)}
      </time>
      <span className="log-line__level">{LOG_LEVELS[entry.level].short}</span>
      <span className="log-line__msg">
        {entry.tag && <span className={`log-line__tag tag-${entry.tag}`}>{LOG_TAGS[entry.tag]}</span>}
        {entry.source === "backend" && (
          <span className="log-line__source" title="Evento enviado pelo backend">
            {entry.operation ?? "backend"}
          </span>
        )}
        {entry.message}
      </span>
    </div>
  );
});
