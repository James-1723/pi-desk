import { useEffect, useRef } from "react";
import { usePiStore } from "../../store/usePiStore";
import { useTheme } from "../../styles/theme";

interface StderrLogDrawerProps {
  embedded?: boolean;
}

export function StderrLogDrawer({ embedded = false }: StderrLogDrawerProps = {}) {
  const { isVogue, isSynthwave } = useTheme();
  const logsOpen = usePiStore((s) => s.logsOpen);
  const stderrLogs = usePiStore((s) => s.stderrLogs);
  const toggleLogs = usePiStore((s) => s.toggleLogs);
  const scrollRef = useRef<HTMLDivElement>(null);

  const isVisible = embedded || logsOpen;

  useEffect(() => {
    if (isVisible && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [isVisible, stderrLogs.length]);

  if (embedded) {
    const paddingClass = isSynthwave ? "px-5 py-3" : isVogue ? "px-6 py-3" : "p-3";
    return (
      <div
        ref={scrollRef}
        className={`h-full w-full bg-terminal-bg text-terminal-text overflow-y-auto ${paddingClass} font-mono text-caption leading-relaxed`}
      >
        {stderrLogs.length === 0 ? (
          <div className="font-mono text-caption text-terminal-muted">
            (No stderr diagnostics received)
          </div>
        ) : (
          stderrLogs.map((entry) => (
            <div key={entry.id} className="whitespace-pre-wrap break-all">
              <span
                className={`${!isVogue && !isSynthwave ? "font-bold " : ""}text-terminal-muted mr-2`}
              >
                [{entry.timestamp}]
              </span>
              <span>{entry.line}</span>
            </div>
          ))
        )}
      </div>
    );
  }

  if (isSynthwave) {
    return (
      <div className="shrink-0 border-t border-rule-strong bg-surface-raised">
        <button
          type="button"
          aria-expanded={logsOpen}
          onClick={toggleLogs}
          className="w-full h-8 px-5 flex items-center justify-between bg-surface-raised text-ink-muted hover:text-ink theme-interactive"
        >
          <div className="flex items-center gap-2.5">
            <span className="theme-label text-status-success">LOG</span>
            <span className="text-rule-strong text-label" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-label text-ink-muted">
              STDERR ({String(stderrLogs.length).padStart(2, "0")})
            </span>
          </div>
          <span className="theme-label">{logsOpen ? "COLLAPSE" : "EXPAND"}</span>
        </button>

        {logsOpen && (
          <div
            ref={scrollRef}
            className="h-44 border-t border-rule bg-terminal-bg text-terminal-text overflow-y-auto px-5 py-3 font-mono text-caption leading-relaxed"
          >
            {stderrLogs.length === 0 ? (
              <div className="font-mono text-caption text-terminal-muted">
                (No stderr diagnostics received)
              </div>
            ) : (
              stderrLogs.map((entry) => (
                <div key={entry.id} className="whitespace-pre-wrap break-all">
                  <span className="text-terminal-muted mr-2">[{entry.timestamp}]</span>
                  <span>{entry.line}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    );
  }

  if (isVogue) {
    return (
      <div className="shrink-0 border-t border-rule bg-surface">
        <button
          type="button"
          aria-expanded={logsOpen}
          onClick={toggleLogs}
          className="w-full h-8 px-6 flex items-center justify-between bg-surface text-ink-muted hover:text-ink theme-interactive"
        >
          <div className="flex items-center gap-2.5">
            <span className="theme-label">LOG</span>
            <span className="text-ink-muted text-label" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-label">
              STDERR ({String(stderrLogs.length).padStart(2, "0")})
            </span>
          </div>
          <span className="theme-label">{logsOpen ? "COLLAPSE" : "EXPAND"}</span>
        </button>

        {logsOpen && (
          <div
            ref={scrollRef}
            className="h-44 border-t border-rule bg-terminal-bg text-terminal-text overflow-y-auto px-6 py-3 font-mono text-caption leading-relaxed"
          >
            {stderrLogs.length === 0 ? (
              <div className="font-mono text-caption text-terminal-muted">
                (No stderr diagnostics received)
              </div>
            ) : (
              stderrLogs.map((entry) => (
                <div key={entry.id} className="whitespace-pre-wrap break-all">
                  <span className="text-terminal-muted mr-2">[{entry.timestamp}]</span>
                  <span>{entry.line}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="shrink-0 border-t-2 border-rule-strong bg-surface">
      <button
        type="button"
        aria-expanded={logsOpen}
        onClick={toggleLogs}
        className="group w-full h-7 px-4 flex items-center justify-between bg-surface text-ink hover:bg-ink hover:text-accent-ink theme-interactive"
      >
        <div className="flex items-center gap-2">
          <span className="theme-label">LOG</span>
          <span className="font-mono text-label text-ink-muted group-hover:text-accent-ink">
            STDERR ({stderrLogs.length})
          </span>
        </div>
        <span className="theme-label">{logsOpen ? "COLLAPSE ▼" : "EXPAND ▲"}</span>
      </button>

      {logsOpen && (
        <div
          ref={scrollRef}
          className="h-44 border-t-2 border-rule-strong bg-terminal-bg text-terminal-text overflow-y-auto p-3 font-mono text-caption leading-relaxed"
        >
          {stderrLogs.length === 0 ? (
            <div className="font-mono text-caption text-terminal-muted">
              (No stderr diagnostics received)
            </div>
          ) : (
            stderrLogs.map((entry) => (
              <div key={entry.id} className="whitespace-pre-wrap break-all">
                <span className="font-bold text-terminal-muted mr-2">[{entry.timestamp}]</span>
                <span>{entry.line}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
