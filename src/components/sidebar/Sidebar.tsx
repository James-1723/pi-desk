import { usePiStore } from "../../store/usePiStore";
import { useTheme } from "../../styles/theme";
import { formatCompactNumber } from "../../utils/pathFormat";
import { BranchTreeSvg } from "./BranchTreeSvg";

interface SidebarProps {
  embedded?: boolean;
}

export function Sidebar({ embedded = false }: SidebarProps = {}) {
  const { isVogue, isSynthwave } = useTheme();
  const sidebarOpen = usePiStore((s) => s.sidebarOpen);
  const sessionId = usePiStore((s) => s.sessionId);
  const sessionName = usePiStore((s) => s.sessionName);
  const sessionTree = usePiStore((s) => s.sessionTree);
  const leafId = usePiStore((s) => s.leafId);
  const stats = usePiStore((s) => s.stats);
  const currentModel = usePiStore((s) => s.currentModel);
  const isStreaming = usePiStore((s) => s.isStreaming);
  const newSession = usePiStore((s) => s.newSession);

  if (!embedded && !sidebarOpen) return null;

  const contextTokens = stats?.contextUsage?.tokens ?? 0;
  const contextWindow = stats?.contextUsage?.contextWindow ?? currentModel?.contextWindow ?? 200_000;
  const contextPercent =
    stats?.contextUsage?.percent ??
    (contextWindow > 0 ? Math.min(100, Math.round((contextTokens / contextWindow) * 1000) / 10) : 0);
  const totalTokens = stats?.tokens?.total ?? 0;

  // =========================================================================
  // Synthwave 1984 Outrun Sidebar
  // - Orbitron 700/900 section titles & large Token display
  // - Violet dividers, compact glowing primary + NEW SESSION button
  // =========================================================================
  if (isSynthwave) {
    const ctxBarColor =
      contextPercent > 95
        ? "bg-status-error"
        : contextPercent > 80
          ? "bg-status-running"
          : "bg-status-success";

    return (
      <aside
        aria-label="Session and branch tree"
        className={
          embedded
            ? "w-full h-full bg-surface-raised flex flex-col overflow-hidden"
            : "w-[272px] lg:w-[292px] max-w-[85vw] shrink-0 bg-surface-raised border-r border-rule-strong flex flex-col h-full overflow-hidden"
        }
      >
        {/* Session Masthead + New Session */}
        <div className="px-5 pt-5 pb-4 border-b border-rule flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="theme-heading text-[11px] text-ink-muted">SESSION</span>
            {stats && (
              <span className="font-mono text-label text-status-success">
                ${stats.cost.toFixed(3)}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <h2
              className="theme-heading text-[15px] leading-snug text-ink truncate m-0"
              title={sessionName ?? sessionId ?? ""}
            >
              {sessionName || sessionId || "UNTITLED SESSION"}
            </h2>
            {sessionId && (
              <div className="font-mono text-label text-ink-muted truncate">{sessionId}</div>
            )}
          </div>

          <button
            type="button"
            disabled={isStreaming}
            onClick={() => void newSession()}
            title="Start new session (⌘N) — RPC command: new_session"
            className={`mt-0.5 w-full py-2 px-3 rounded-control border theme-label theme-interactive flex items-center justify-between ${
              isStreaming
                ? "border-rule bg-surface-subtle text-ink-muted cursor-not-allowed"
                : "border-accent bg-surface text-ink hover:bg-accent hover:text-accent-ink theme-glow"
            }`}
          >
            <span>+ NEW SESSION</span>
            <span className="font-mono text-label tracking-normal">⌘N</span>
          </button>
        </div>

        {/* Orbitron Large Token & Context Telemetry */}
        <div className="px-5 py-4 border-b border-rule flex flex-col gap-3 bg-surface">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <div className="theme-label text-ink-muted mb-1">TOKENS</div>
              <div
                className="theme-display-heavy text-[28px] leading-none text-ink theme-glow-text"
                title={`${totalTokens.toLocaleString()} total tokens`}
              >
                {formatCompactNumber(totalTokens)}
              </div>
            </div>
            <div className="text-right">
              <div className="theme-label text-ink-muted mb-1">CONTEXT</div>
              <div
                className={`theme-heading text-[20px] leading-none ${
                  contextPercent > 95
                    ? "text-status-error"
                    : contextPercent > 80
                      ? "text-status-running"
                      : "text-status-success"
                }`}
              >
                {contextPercent.toFixed(0)}%
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div
              role="progressbar"
              aria-label="Context window usage"
              aria-valuenow={Math.round(contextPercent)}
              aria-valuemin={0}
              aria-valuemax={100}
              className="w-full h-[2px] bg-surface-raised overflow-hidden"
            >
              <div
                className={`h-full transition-[width] duration-theme ease-theme ${ctxBarColor}`}
                style={{ width: `${Math.min(100, Math.max(2, contextPercent))}%` }}
              />
            </div>
            <div className="flex items-center justify-between font-mono text-label text-ink-muted">
              <span>{formatCompactNumber(contextTokens)} used</span>
              <span>{formatCompactNumber(contextWindow)} max</span>
            </div>
          </div>
        </div>

        {/* Branch Tree Header */}
        <div className="px-5 pt-4 pb-3 border-b border-rule flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="theme-heading text-[11px] text-ink">BRANCH TREE</span>
            <span className="theme-label text-ink-muted">READ-ONLY</span>
          </div>
          <p className="text-caption text-ink-muted leading-relaxed m-0">
            Read via <span className="font-mono text-ink-soft">get_tree</span>; in-place{" "}
            <span className="font-mono text-ink-soft">navigateTree</span> is not exposed in RPC mode.
          </p>
        </div>

        {/* Scrollable SVG Tree */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-3 bg-surface-raised">
          <BranchTreeSvg tree={sessionTree} leafId={leafId} />
        </div>

        {/* Outrun Legend */}
        <div className="px-5 py-3 border-t border-rule bg-surface flex items-center gap-4 theme-label text-ink-muted">
          <div className="flex items-center gap-1.5">
            <span
              className="inline-block w-2 h-2 rounded-full bg-status-success"
              aria-hidden="true"
            />
            <span>ACTIVE</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className="inline-block w-2 h-2 rounded-full border border-rule-strong bg-surface"
              aria-hidden="true"
            />
            <span>BRANCH</span>
          </div>
        </div>
      </aside>
    );
  }

  // =========================================================================
  // Vogue Editorial Sidebar
  // =========================================================================
  if (isVogue) {
    return (
      <aside
        aria-label="Session and branch tree"
        className={
          embedded
            ? "w-full h-full bg-surface flex flex-col overflow-hidden"
            : "w-[272px] lg:w-[292px] max-w-[85vw] shrink-0 bg-surface border-r border-rule flex flex-col h-full overflow-hidden"
        }
      >
        {/* Session Masthead + New Session */}
        <div className="px-6 pt-6 pb-5 border-b border-rule flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="theme-label text-ink-muted">SESSION</span>
            {stats && (
              <span className="font-mono text-label text-ink-muted">${stats.cost.toFixed(3)}</span>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <h2
              className="font-display text-[22px] leading-snug text-ink truncate m-0"
              title={sessionName ?? sessionId ?? ""}
            >
              {sessionName || sessionId || "Untitled session"}
            </h2>
            {sessionId && (
              <div className="font-mono text-label text-ink-muted truncate">{sessionId}</div>
            )}
          </div>

          <button
            type="button"
            disabled={isStreaming}
            onClick={() => void newSession()}
            title="Start new session (⌘N) — RPC command: new_session"
            className={`mt-1 w-full py-2 px-3 border border-rule-strong theme-label theme-interactive flex items-center justify-between ${
              isStreaming
                ? "bg-surface-subtle text-ink-muted cursor-not-allowed"
                : "bg-surface text-ink hover:bg-ink hover:text-accent-ink hover:border-ink"
            }`}
          >
            <span>+ NEW SESSION</span>
            <span className="font-mono text-label tracking-normal">⌘N</span>
          </button>
        </div>

        {/* Editorial Token & Context Window Display */}
        <div className="px-6 py-4 border-b border-rule flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <div className="theme-label text-ink-muted mb-1">TOKENS</div>
              <div
                className="font-display text-[32px] leading-none tracking-[-0.02em] text-ink"
                title={`${totalTokens.toLocaleString()} total tokens`}
              >
                {formatCompactNumber(totalTokens)}
              </div>
            </div>
            <div className="text-right">
              <div className="theme-label text-ink-muted mb-1">CONTEXT</div>
              <div className="font-display text-[22px] leading-none text-ink">
                {contextPercent.toFixed(0)}%
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div
              role="progressbar"
              aria-label="Context window usage"
              aria-valuenow={Math.round(contextPercent)}
              aria-valuemin={0}
              aria-valuemax={100}
              className="w-full h-[1px] bg-rule overflow-hidden"
            >
              <div
                className={`h-full transition-[width] duration-theme ease-theme ${
                  contextPercent > 95 ? "bg-status-error" : "bg-ink"
                }`}
                style={{ width: `${Math.min(100, Math.max(2, contextPercent))}%` }}
              />
            </div>
            <div className="flex items-center justify-between font-mono text-label text-ink-muted">
              <span>{formatCompactNumber(contextTokens)} used</span>
              <span>{formatCompactNumber(contextWindow)} max</span>
            </div>
          </div>
        </div>

        {/* Branch Tree Section Header */}
        <div className="px-6 pt-4 pb-3 border-b border-rule flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="theme-label text-ink">BRANCH TREE</span>
            <span className="theme-label text-ink-muted">READ-ONLY</span>
          </div>
          <p className="text-caption text-ink-muted leading-relaxed m-0">
            Read via <span className="font-mono text-ink-soft">get_tree</span>; in-place{" "}
            <span className="font-mono text-ink-soft">navigateTree</span> is not exposed in RPC mode.
          </p>
        </div>

        {/* Scrollable Hairline SVG Tree */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-3 bg-surface">
          <BranchTreeSvg tree={sessionTree} leafId={leafId} />
        </div>

        {/* Minimal Editorial Legend */}
        <div className="px-6 py-3 border-t border-rule bg-surface flex items-center gap-5 theme-label text-ink-muted">
          <div className="flex items-center gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-accent" aria-hidden="true" />
            <span>CURRENT</span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className="inline-block w-2 h-2 rounded-full border border-ink bg-surface"
              aria-hidden="true"
            />
            <span>BRANCH</span>
          </div>
        </div>
      </aside>
    );
  }

  // =========================================================================
  // Bauhaus 1923 Sidebar (Preserved via Semantic Tokens)
  // =========================================================================
  return (
    <aside
      aria-label="Session and branch tree"
      className={
        embedded
          ? "w-full h-full bg-surface-subtle flex flex-col overflow-hidden"
          : "w-[260px] lg:w-[280px] max-w-[85vw] shrink-0 bg-surface-subtle border-r-2 border-rule-strong flex flex-col h-full overflow-hidden"
      }
    >
      {/* Top solid primary block with NEW SESSION button */}
      <div className="bg-status-error border-b-2 border-rule-strong p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <span className="theme-label text-status-error-ink">SESSION CONTROL</span>
          <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
            <polygon
              points="8,1 15,13 1,13"
              fill="var(--status-running)"
              stroke="var(--ink)"
              strokeWidth="1.5"
            />
          </svg>
        </div>
        <button
          type="button"
          disabled={isStreaming}
          onClick={() => void newSession()}
          title="Start new session (⌘N) — RPC command: new_session"
          className={`w-full py-2.5 px-3 border-2 border-rule-strong theme-label text-caption theme-interactive flex items-center justify-between ${
            isStreaming
              ? "bg-surface-subtle text-ink-muted cursor-not-allowed"
              : "bg-surface-elevated text-ink hover:bg-ink hover:text-accent-ink"
          }`}
        >
          <span>+ NEW SESSION</span>
          <span className="font-mono text-label">⌘N</span>
        </button>
      </div>

      {/* Session Metadata Strip */}
      <div className="px-3 py-2.5 border-b-2 border-rule-strong bg-surface flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <span className="theme-label text-ink-soft">ACTIVE SESSION</span>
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
      <div className="px-3 py-2 border-b border-rule bg-status-running text-status-running-ink flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <span className="theme-label">BRANCH TREE (GET_TREE)</span>
          <span className="theme-label px-1 border border-rule bg-surface-elevated text-ink">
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
      <div className="flex-1 overflow-y-auto overflow-x-hidden p-2 bg-surface-subtle">
        <BranchTreeSvg tree={sessionTree} leafId={leafId} />
      </div>

      {/* Geometric Bauhaus Footer Legend */}
      <div className="px-3 py-2 border-t-2 border-rule-strong bg-surface flex items-center justify-between theme-label">
        <div className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-accent border border-rule" />
          <span>ACTIVE</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-surface border border-rule" />
          <span>OTHER</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 bg-surface border border-rule" />
          <span>BRANCH</span>
        </div>
      </div>
    </aside>
  );
}
