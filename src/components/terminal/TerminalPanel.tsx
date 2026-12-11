import { useEffect } from "react";
import { usePiStore } from "../../store/usePiStore";
import { useTerminalStore } from "../../store/useTerminalStore";
import { useTheme } from "../../styles/theme";
import { applyThemeToAllTerminals } from "../../terminal/terminalRegistry";
import { TerminalViewport } from "./TerminalViewport";

interface TerminalPanelProps {
  active: boolean;
}

function formatShortCwd(cwd: string): string {
  const trimmed = cwd.replace(/\/+$/, "");
  if (!trimmed) return "/";
  const parts = trimmed.split("/").filter(Boolean);
  if (parts.length <= 2) return trimmed;
  return `…/${parts.slice(-2).join("/")}`;
}

export function TerminalPanel({ active }: TerminalPanelProps) {
  const { theme, isVogue, isSynthwave } = useTheme();
  const cwd = usePiStore((s) => s.cwd);

  const tabs = useTerminalStore((s) => s.tabs);
  const activeTabId = useTerminalStore((s) => s.activeTabId);
  const spawning = useTerminalStore((s) => s.spawning);
  const error = useTerminalStore((s) => s.error);
  const focusRequestSeq = useTerminalStore((s) => s.focusRequestSeq);
  const createTab = useTerminalStore((s) => s.createTab);
  const ensureInitialTab = useTerminalStore((s) => s.ensureInitialTab);
  const selectTab = useTerminalStore((s) => s.selectTab);
  const closeTab = useTerminalStore((s) => s.closeTab);
  const restartTab = useTerminalStore((s) => s.restartTab);
  const clearActiveTerminal = useTerminalStore((s) => s.clearActiveTerminal);
  const clearError = useTerminalStore((s) => s.clearError);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;

  // Auto-open the first shell session when Terminal tab is opened and empty
  useEffect(() => {
    if (active && tabs.length === 0 && !spawning && !error) {
      void ensureInitialTab();
    }
  }, [active, tabs.length, spawning, error, ensureInitialTab]);

  // Synchronize xterm.js canvas palette and font whenever the Luther theme changes
  useEffect(() => {
    // Wait a frame so data-theme CSS variables have committed to computed styles
    const rafId = window.requestAnimationFrame(() => {
      applyThemeToAllTerminals(theme);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [theme]);

  const toolbarClass = isSynthwave
    ? "h-8 px-3 border-b border-rule bg-terminal-header-bg"
    : isVogue
      ? "h-8 px-4 border-b border-rule bg-terminal-header-bg"
      : "h-7 px-2 border-b-2 border-rule-strong bg-terminal-header-bg";

  const getSessionTabClass = (isSelected: boolean) => {
    if (isSynthwave) {
      return isSelected
        ? "bg-terminal-bg text-status-success border-b-2 border-status-success border-r border-r-rule"
        : "bg-terminal-header-bg text-ink-muted hover:text-ink hover:bg-surface-subtle border-b-2 border-transparent border-r border-r-rule";
    }
    if (isVogue) {
      return isSelected
        ? "bg-terminal-bg text-ink border-b border-accent border-r border-r-rule"
        : "bg-terminal-header-bg text-ink-muted hover:text-ink border-b border-transparent border-r border-r-rule";
    }
    return isSelected
      ? "bg-ink text-accent-ink border-r-2 border-rule-strong"
      : "bg-terminal-header-bg text-ink hover:bg-surface-subtle border-r-2 border-rule-strong";
  };

  const actionButtonClass = isSynthwave
    ? "px-2 py-0.5 rounded-control border border-rule text-ink-muted hover:text-status-success hover:border-status-success theme-label theme-interactive"
    : isVogue
      ? "px-2 py-0.5 text-ink-muted hover:text-ink theme-label theme-interactive"
      : "px-2 py-0.5 border border-rule-strong bg-surface-elevated text-ink hover:bg-ink hover:text-accent-ink theme-label theme-interactive";

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-terminal-bg text-terminal-text">
      {/* Terminal session tab strip & actions */}
      <div
        className={`shrink-0 flex items-center justify-between gap-2 select-none overflow-hidden ${toolbarClass}`}
      >
        <div
          role="tablist"
          aria-label="Terminal sessions"
          className="flex items-stretch h-full overflow-x-auto min-w-0 flex-1"
        >
          {tabs.map((tab) => {
            const isSelected = tab.id === activeTabId;
            const dotClass =
              tab.status === "running"
                ? !isVogue && !isSynthwave && isSelected
                  ? "bg-accent-ink"
                  : "bg-status-success"
                : tab.exitCode && tab.exitCode !== 0
                  ? "bg-status-error"
                  : "bg-ink-muted";

            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isSelected}
                tabIndex={0}
                title={`${tab.title} #${tab.index} — ${tab.cwd}${
                  tab.pid ? ` (PID ${tab.pid})` : tab.mode === "mock" ? " (Mock PTY)" : ""
                }`}
                onClick={() => selectTab(tab.id)}
                onMouseDown={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    void closeTab(tab.id);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    selectTab(tab.id);
                  }
                }}
                className={`group flex items-center gap-1.5 pl-2.5 pr-1.5 shrink-0 max-w-[190px] cursor-pointer theme-interactive ${getSessionTabClass(
                  isSelected
                )}`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block w-1.5 h-1.5 shrink-0 ${
                    isVogue || isSynthwave ? "rounded-full" : "rounded-none"
                  } ${dotClass}`}
                />
                <span className="font-mono text-caption truncate">
                  {tab.title} {tab.index}
                </span>
                {tab.status === "exited" && (
                  <span
                    className={`font-mono text-[10px] shrink-0 ${
                      !isVogue && !isSynthwave && isSelected
                        ? "text-accent-ink opacity-80"
                        : "text-terminal-muted"
                    }`}
                  >
                    EXIT
                  </span>
                )}
                <button
                  type="button"
                  aria-label={`Kill terminal ${tab.title} ${tab.index}`}
                  title="Kill terminal session"
                  onClick={(e) => {
                    e.stopPropagation();
                    void closeTab(tab.id);
                  }}
                  className={`px-1 py-0.5 text-caption leading-none shrink-0 theme-interactive ${
                    !isVogue && !isSynthwave && isSelected
                      ? "text-accent-ink hover:text-status-error"
                      : "text-ink-muted hover:text-status-error"
                  }`}
                >
                  ×
                </button>
              </div>
            );
          })}

          <button
            type="button"
            disabled={spawning}
            onClick={() => void createTab()}
            aria-label="New terminal tab"
            title={`New terminal in ${cwd || "~"}`}
            className={`px-2.5 flex items-center gap-1 shrink-0 theme-label theme-interactive disabled:opacity-40 ${
              isSynthwave
                ? "text-ink-muted hover:text-status-success"
                : isVogue
                  ? "text-ink-muted hover:text-accent"
                  : "text-ink hover:bg-ink hover:text-accent-ink"
            }`}
          >
            <span>+ NEW</span>
          </button>
        </div>

        {/* Right-side active terminal metadata & actions */}
        <div className="shrink-0 flex items-center gap-2">
          {activeTab && (
            <span
              title={activeTab.cwd}
              className="hidden sm:inline font-mono text-label text-terminal-muted truncate max-w-[200px]"
            >
              {activeTab.mode === "mock" ? "MOCK · " : ""}
              {formatShortCwd(activeTab.cwd)}
            </span>
          )}

          {activeTab?.status === "exited" && (
            <button
              type="button"
              disabled={spawning}
              onClick={() => void restartTab(activeTab.id)}
              title="Restart shell session"
              className={actionButtonClass}
            >
              RESTART
            </button>
          )}

          {activeTab && (
            <button
              type="button"
              onClick={clearActiveTerminal}
              title="Clear terminal buffer (⌘K)"
              className={actionButtonClass}
            >
              CLEAR
            </button>
          )}
        </div>
      </div>

      {/* Error banner */}
      {error && (
        <div className="shrink-0 px-4 py-1.5 border-b border-rule bg-surface text-terminal-error font-mono text-caption flex items-center justify-between gap-2">
          <span className="truncate">{error}</span>
          <button
            type="button"
            onClick={clearError}
            className="theme-label text-ink-muted hover:text-ink shrink-0"
          >
            DISMISS
          </button>
        </div>
      )}

      {/* Active xterm viewport or empty state */}
      <div className="flex-1 min-h-0 overflow-hidden relative bg-terminal-bg">
        {activeTab ? (
          <TerminalViewport
            tabId={activeTab.id}
            visible={active}
            focusRequestSeq={focusRequestSeq}
          />
        ) : (
          <div className="h-full w-full flex flex-col items-center justify-center gap-3 px-6 text-center">
            <p className="m-0 font-mono text-caption text-terminal-muted">
              {spawning ? "Starting shell session…" : "No active terminal sessions."}
            </p>
            {!spawning && (
              <button
                type="button"
                onClick={() => void createTab()}
                className={`px-3 py-1.5 rounded-control theme-label theme-interactive ${
                  isSynthwave
                    ? "border border-status-success text-status-success hover:bg-status-success hover:text-status-success-ink"
                    : isVogue
                      ? "border border-rule-strong text-ink hover:border-ink"
                      : "border-2 border-rule-strong bg-surface-elevated text-ink hover:bg-ink hover:text-accent-ink"
                }`}
              >
                + NEW TERMINAL
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
