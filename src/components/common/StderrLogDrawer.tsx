import { useEffect, useRef } from "react";
import { usePiStore } from "../../store/usePiStore";

export function StderrLogDrawer() {
  const logsOpen = usePiStore((s) => s.logsOpen);
  const stderrLogs = usePiStore((s) => s.stderrLogs);
  const toggleLogs = usePiStore((s) => s.toggleLogs);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (logsOpen && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logsOpen, stderrLogs.length]);

  return (
    <div className="shrink-0 border-t-2 border-line-strong bg-paper">
      {/* Collapsible Toggle Strip */}
      <button
        type="button"
        aria-expanded={logsOpen}
        onClick={toggleLogs}
        className="group w-full h-7 px-4 flex items-center justify-between bg-paper text-jet hover:bg-jet hover:text-accent-ink bauhaus-interactive"
      >
        <div className="flex items-center gap-2">
          <span className="bauhaus-label text-label">LOG</span>
          <span className="font-mono text-label text-ink-muted group-hover:text-accent-ink">
            STDERR ({stderrLogs.length})
          </span>
        </div>
        <span className="bauhaus-label text-label">{logsOpen ? "COLLAPSE ▼" : "EXPAND ▲"}</span>
      </button>

      {logsOpen && (
        <div
          ref={scrollRef}
          className="h-44 border-t-2 border-line-strong bg-surface text-jet overflow-y-auto p-3 font-mono text-caption leading-relaxed"
        >
          {stderrLogs.length === 0 ? (
            <div className="font-mono text-caption text-ink-muted">
              (No stderr diagnostics received)
            </div>
          ) : (
            stderrLogs.map((entry) => (
              <div key={entry.id} className="whitespace-pre-wrap break-all">
                <span className="font-bold text-ink-muted mr-2">[{entry.timestamp}]</span>
                <span>{entry.line}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
