import { usePiStore } from "../../store/usePiStore";
import { BranchTreeSvg } from "./BranchTreeSvg";

export function Sidebar() {
  const sidebarOpen = usePiStore((s) => s.sidebarOpen);
  const sessionId = usePiStore((s) => s.sessionId);
  const sessionName = usePiStore((s) => s.sessionName);
  const sessionTree = usePiStore((s) => s.sessionTree);
  const leafId = usePiStore((s) => s.leafId);
  const stats = usePiStore((s) => s.stats);
  const isStreaming = usePiStore((s) => s.isStreaming);
  const newSession = usePiStore((s) => s.newSession);

  if (!sidebarOpen) return null;

  return (
    <aside
      aria-label="Session and branch tree"
      className="w-[260px] lg:w-[280px] max-w-[85vw] shrink-0 bg-surface border-r-2 border-line-strong flex flex-col h-full overflow-hidden"
    >
      {/* Top solid RED Bauhaus primary block with NEW SESSION button */}
      <div className="bg-red border-b-2 border-line-strong p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <span className="bauhaus-label text-label text-accent-ink">SESSION CONTROL</span>
          {/* Geometric Bauhaus triangle ornament */}
          <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
            <polygon
              points="8,1 15,13 1,13"
              fill="var(--taste-warn)"
              stroke="var(--taste-ink)"
              strokeWidth="1.5"
            />
          </svg>
        </div>
        <button
          type="button"
          disabled={isStreaming}
          onClick={() => void newSession()}
          title="Start new session (⌘N) — RPC command: new_session"
          className={`w-full py-2.5 px-3 border-2 border-line-strong bauhaus-label text-caption bauhaus-interactive flex items-center justify-between ${
            isStreaming
              ? "bg-surface text-ink-muted cursor-not-allowed"
              : "bg-elevated text-jet hover:bg-jet hover:text-accent-ink"
          }`}
        >
          <span>+ NEW SESSION</span>
          <span className="font-mono text-label">⌘N</span>
        </button>
      </div>

      {/* Session Metadata Strip */}
      <div className="px-3 py-2.5 border-b-2 border-line-strong bg-paper flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <span className="bauhaus-label text-label text-ink-soft">ACTIVE SESSION</span>
          {stats && (
            <span className="font-mono text-label text-ink-muted">${stats.cost.toFixed(3)}</span>
          )}
        </div>
        <div className="font-mono text-caption font-bold truncate" title={sessionName ?? sessionId ?? ""}>
          {sessionName || sessionId || "NO SESSION"}
        </div>
        {sessionId && (
          <div className="font-mono text-label text-ink-muted truncate">{sessionId}</div>
        )}
      </div>

      {/* Branch Tree Section Header + RPC Read-only Notice */}
      <div className="px-3 py-2 border-b border-line bg-yellow text-jet flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <span className="bauhaus-label text-label">BRANCH TREE (GET_TREE)</span>
          <span className="bauhaus-label text-label px-1 border border-line bg-elevated">
            READ-ONLY
          </span>
        </div>
        <p className="text-caption leading-snug font-medium">
          Branch switching disabled: Pi RPC exposes <span className="font-mono">get_tree</span> &{" "}
          <span className="font-mono">fork</span>, but not in-place{" "}
          <span className="font-mono">navigateTree</span>.
        </p>
      </div>

      {/* Scrollable SVG Tree */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden p-2 bg-surface">
        <BranchTreeSvg tree={sessionTree} leafId={leafId} />
      </div>

      {/* Geometric Bauhaus Footer Legend */}
      <div className="px-3 py-2 border-t-2 border-line-strong bg-paper flex items-center justify-between text-label bauhaus-label">
        <div className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-blue border border-line" />
          <span>ACTIVE</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-paper border border-line" />
          <span>OTHER</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 bg-paper border border-line" />
          <span>BRANCH</span>
        </div>
      </div>
    </aside>
  );
}
