import { useExplorerStore } from "../../store/useExplorerStore";
import { useSessionHistoryStore } from "../../store/useSessionHistoryStore";
import { useTheme } from "../../styles/theme";

export function WorkspaceTabBar() {
  const { isVogue, isSynthwave } = useTheme();
  const openTabs = useExplorerStore((s) => s.openTabs);
  const activeCenterTab = useExplorerStore((s) => s.activeCenterTab);
  const gitStatus = useExplorerStore((s) => s.gitStatus);
  const setActiveCenterTab = useExplorerStore((s) => s.setActiveCenterTab);
  const closeTab = useExplorerStore((s) => s.closeTab);
  const closeAllTabs = useExplorerStore((s) => s.closeAllTabs);

  const isReviewingHistory = useSessionHistoryStore((s) =>
    Boolean(s.previewPath || s.previewSession || s.previewLoading || s.previewError)
  );

  if (openTabs.length === 0) return null;

  const barClass = isSynthwave
    ? "h-9 bg-surface-raised border-b border-rule-strong"
    : isVogue
      ? "h-9 bg-surface border-b border-rule"
      : "h-8 bg-surface border-b-2 border-rule-strong";

  const chatActive = activeCenterTab === "chat";

  const getTabClass = (active: boolean) => {
    if (isSynthwave) {
      return active
        ? "bg-surface text-status-success border-b-2 border-status-success border-r border-r-rule"
        : "bg-surface-raised text-ink-muted hover:text-ink hover:bg-surface-subtle border-b-2 border-transparent border-r border-r-rule";
    }
    if (isVogue) {
      return active
        ? "bg-surface text-ink border-b border-accent border-r border-r-rule"
        : "bg-surface-subtle text-ink-muted hover:text-ink border-b border-transparent border-r border-r-rule";
    }
    return active
      ? "bg-ink text-accent-ink border-r-2 border-rule-strong"
      : "bg-surface text-ink hover:bg-surface-subtle border-r-2 border-rule-strong";
  };

  return (
    <div
      role="tablist"
      aria-label="Workspace tabs"
      className={`shrink-0 flex items-stretch justify-between select-none overflow-hidden ${barClass}`}
    >
      <div className="flex items-stretch overflow-x-auto min-w-0 flex-1">
        {/* Pinned Chat Tab */}
        <button
          type="button"
          role="tab"
          aria-selected={chatActive}
          onClick={() => setActiveCenterTab("chat")}
          className={`px-3.5 flex items-center gap-2 shrink-0 theme-label theme-interactive ${getTabClass(
            chatActive
          )}`}
        >
          <span>CHAT</span>
          {isReviewingHistory && (
            <span className="font-mono text-[10px] opacity-80">HISTORY</span>
          )}
        </button>

        {/* Read-only File Preview Tabs */}
        {openTabs.map((tab) => {
          const active = activeCenterTab === tab.path;
          const status = gitStatus[tab.relativePath];
          return (
            <div
              key={tab.path}
              role="tab"
              aria-selected={active}
              tabIndex={0}
              title={`${tab.relativePath} (Read-only preview)`}
              onClick={() => setActiveCenterTab(tab.path)}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  closeTab(tab.path);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setActiveCenterTab(tab.path);
                }
              }}
              className={`group flex items-center gap-2 pl-3 pr-1.5 shrink-0 max-w-[220px] cursor-pointer theme-interactive ${getTabClass(
                active
              )}`}
            >
              <span className="font-mono text-caption truncate">{tab.name}</span>
              {status && (
                <span
                  className={`font-mono text-label shrink-0 ${
                    !isVogue && !isSynthwave && active
                      ? "text-accent-ink"
                      : isVogue
                        ? "text-accent"
                        : "text-status-running"
                  }`}
                >
                  {status}
                </span>
              )}
              <button
                type="button"
                aria-label={`Close ${tab.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.path);
                }}
                className={`px-1 py-0.5 text-caption leading-none shrink-0 theme-interactive ${
                  !isVogue && !isSynthwave && active
                    ? "text-accent-ink hover:text-status-error"
                    : "text-ink-muted hover:text-status-error"
                }`}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>

      {openTabs.length > 1 && (
        <button
          type="button"
          onClick={closeAllTabs}
          title="Close all file preview tabs"
          className={`px-3 shrink-0 theme-label theme-interactive ${
            isSynthwave
              ? "border-l border-rule text-ink-muted hover:text-accent"
              : isVogue
                ? "border-l border-rule text-ink-muted hover:text-accent"
                : "border-l-2 border-rule-strong bg-surface text-ink hover:bg-ink hover:text-accent-ink"
          }`}
        >
          CLOSE ALL
        </button>
      )}
    </div>
  );
}
