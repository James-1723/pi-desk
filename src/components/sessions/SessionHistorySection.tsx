import { useMemo } from "react";
import { usePiStore } from "../../store/usePiStore";
import { useSessionHistoryStore } from "../../store/useSessionHistoryStore";
import { useTheme } from "../../styles/theme";
import { formatLastTwoSegments, formatRelativeTime } from "../../utils/pathFormat";

interface SessionHistorySectionProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  expandFill?: boolean;
}

export function SessionHistorySection({
  collapsed,
  onToggleCollapse,
  expandFill = false,
}: SessionHistorySectionProps) {
  const { isVogue, isSynthwave } = useTheme();
  const activeCwd = usePiStore((s) => s.cwd);
  const activeSessionId = usePiStore((s) => s.sessionId);
  const activeSessionFile = usePiStore((s) => s.sessionFile);
  const isStreaming = usePiStore((s) => s.isStreaming);

  const scope = useSessionHistoryStore((s) => s.scope);
  const sessions = useSessionHistoryStore((s) => s.sessions);
  const searchQuery = useSessionHistoryStore((s) => s.searchQuery);
  const loading = useSessionHistoryStore((s) => s.loading);
  const error = useSessionHistoryStore((s) => s.error);
  const previewPath = useSessionHistoryStore((s) => s.previewPath);
  const resumingPath = useSessionHistoryStore((s) => s.resumingPath);
  const feedbackMessage = useSessionHistoryStore((s) => s.feedbackMessage);

  const setScope = useSessionHistoryStore((s) => s.setScope);
  const setSearchQuery = useSessionHistoryStore((s) => s.setSearchQuery);
  const refresh = useSessionHistoryStore((s) => s.refresh);
  const openPreview = useSessionHistoryStore((s) => s.openPreview);
  const resumeSession = useSessionHistoryStore((s) => s.resumeSession);

  const filteredSessions = useMemo(() => {
    const terms = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return sessions;
    return sessions.filter((s) => {
      const haystack = [
        s.name ?? "",
        s.id,
        s.firstUserMessage ?? "",
        s.lastMessagePreview ?? "",
        s.model ?? "",
        s.cwd,
        s.searchText,
      ]
        .join(" ")
        .toLowerCase();
      return terms.every((t) => haystack.includes(t));
    });
  }, [sessions, searchQuery]);

  const sectionWrapperClass = collapsed
    ? "shrink-0 border-b border-rule"
    : expandFill
      ? "flex-1 min-h-0 flex flex-col overflow-hidden border-b border-rule"
      : "flex-1 min-h-0 basis-1/2 flex flex-col overflow-hidden border-b border-rule";

  const headerPadClass = isSynthwave
    ? "px-5 pt-3 pb-2.5 bg-surface-raised border-b border-rule"
    : isVogue
      ? "px-6 pt-3 pb-2.5 bg-surface border-b border-rule"
      : "px-3 py-2 bg-surface border-b-2 border-rule-strong";

  const controlBtnClass = isSynthwave
    ? "h-5 px-1.5 rounded-control border border-rule bg-surface text-ink-muted hover:border-status-success hover:text-status-success font-mono text-label theme-interactive"
    : isVogue
      ? "h-5 px-1.5 border border-rule bg-surface text-ink-muted hover:border-ink hover:text-ink font-mono text-label theme-interactive"
      : "h-5 px-1.5 border border-rule bg-surface-elevated text-ink hover:bg-ink hover:text-accent-ink font-mono text-label theme-interactive";

  const activeScopeBtnClass = isSynthwave
    ? "h-5 px-1.5 rounded-control border border-status-success bg-surface text-status-success font-mono text-label theme-interactive"
    : isVogue
      ? "h-5 px-1.5 border border-ink bg-ink text-accent-ink font-mono text-label theme-interactive"
      : "h-5 px-1.5 border border-rule bg-ink text-accent-ink font-mono text-label theme-interactive";

  const searchInputWrapClass = isSynthwave
    ? "flex items-center rounded-control border border-rule-strong bg-surface focus-within:border-status-success theme-focus-glow theme-interactive"
    : isVogue
      ? "flex items-center border-b border-rule-strong focus-within:border-ink theme-interactive"
      : "flex items-center border-2 border-rule-strong bg-surface-elevated";

  return (
    <section aria-label="Session history" className={sectionWrapperClass}>
      {/* Section Header */}
      <div className={`shrink-0 flex flex-col gap-2 ${collapsed ? "border-b-0 " : ""}${headerPadClass}`}>
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={!collapsed}
            className="flex items-center gap-1.5 min-w-0 text-left group theme-interactive"
            title={collapsed ? "Expand session history" : "Collapse session history"}
          >
            <span aria-hidden="true" className="font-mono text-[10px] text-ink-muted w-2.5 shrink-0">
              {collapsed ? "▸" : "▾"}
            </span>
            <span
              className={
                isSynthwave
                  ? "theme-heading text-[11px] text-ink group-hover:text-status-success"
                  : isVogue
                    ? "theme-label text-ink group-hover:text-accent"
                    : "theme-label text-ink"
              }
            >
              HISTORY
            </span>
            <span className="font-mono text-label text-ink-muted shrink-0">
              {searchQuery.trim() ? `${filteredSessions.length}/${sessions.length}` : sessions.length}
            </span>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            {feedbackMessage && (
              <span className="font-mono text-label text-status-success mr-1 truncate max-w-[90px]">
                {feedbackMessage}
              </span>
            )}
            <button
              type="button"
              onClick={() => void setScope(scope === "cwd" ? "all" : "cwd")}
              aria-pressed={scope === "all"}
              aria-label="Toggle session workspace scope"
              title={
                scope === "cwd"
                  ? "Showing sessions in current workspace (click for all workspaces)"
                  : "Showing sessions across all workspaces (click for current workspace)"
              }
              className={scope === "all" ? activeScopeBtnClass : controlBtnClass}
            >
              {scope === "cwd" ? "CWD" : "ALL"}
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              aria-label="Refresh session history"
              title="Refresh session history"
              className={controlBtnClass}
            >
              ↻
            </button>
          </div>
        </div>

        {/* Inline Search Box */}
        {!collapsed && (
          <div className={searchInputWrapClass}>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search sessions"
              placeholder="Search sessions…"
              className="flex-1 min-w-0 bg-transparent px-2 py-1 font-mono text-caption text-ink placeholder:text-ink-muted focus-visible:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear session search"
                className="px-2 py-1 text-ink-muted hover:text-ink text-caption"
              >
                ×
              </button>
            )}
          </div>
        )}
      </div>

      {/* Scrollable Session List */}
      {!collapsed && (
        <div
          role="list"
          aria-label="Recorded sessions"
          className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden ${
            isSynthwave
              ? "px-3 py-2 bg-surface-raised flex flex-col gap-1"
              : isVogue
                ? "px-4 py-1.5 bg-surface divide-y divide-rule"
                : "p-2 bg-surface-subtle flex flex-col gap-1.5"
          }`}
        >
          {error ? (
            <div className="px-2 py-2 font-mono text-caption text-status-error break-words">
              {error}
            </div>
          ) : loading && sessions.length === 0 ? (
            <div className="px-2 py-2 font-mono text-caption text-ink-muted">
              Scanning sessions…
            </div>
          ) : filteredSessions.length === 0 ? (
            <div className="px-2 py-3 flex flex-col gap-2">
              <div className="font-mono text-caption text-ink-muted">
                {searchQuery.trim()
                  ? "No matching sessions."
                  : scope === "cwd"
                    ? "No sessions found for this workspace."
                    : "No recorded sessions found."}
              </div>
              {scope === "cwd" && !searchQuery.trim() && (
                <button
                  type="button"
                  onClick={() => void setScope("all")}
                  className={`self-start px-2 py-1 theme-label theme-interactive ${
                    isSynthwave
                      ? "rounded-control border border-rule-strong bg-surface text-status-success hover:border-status-success"
                      : isVogue
                        ? "border border-rule text-ink hover:border-ink"
                        : "border border-rule bg-surface-elevated text-ink hover:bg-ink hover:text-accent-ink"
                  }`}
                >
                  SHOW ALL WORKSPACES
                </button>
              )}
            </div>
          ) : (
            filteredSessions.map((session) => {
              const isLive =
                (Boolean(activeSessionFile) && session.filePath === activeSessionFile) ||
                (!activeSessionFile &&
                  Boolean(activeSessionId) &&
                  session.id === activeSessionId &&
                  session.cwd === activeCwd);
              const isPreviewed = previewPath === session.filePath;
              const isResuming = resumingPath === session.filePath;
              const title = session.name || session.firstUserMessage || session.id;
              const relTime = formatRelativeTime(session.updatedAt);

              const rowClass = isSynthwave
                ? isPreviewed
                  ? "rounded-control border border-accent bg-surface px-2.5 py-2"
                  : isLive
                    ? "rounded-control border border-status-success bg-surface px-2.5 py-2"
                    : "rounded-control border border-transparent hover:border-rule hover:bg-surface px-2.5 py-2"
                : isVogue
                  ? isPreviewed
                    ? "bg-surface-subtle border-l-2 border-l-accent px-2.5 py-2.5"
                    : isLive
                      ? "bg-surface-subtle border-l-2 border-l-ink px-2.5 py-2.5"
                      : "hover:bg-surface-subtle px-2.5 py-2.5"
                  : isPreviewed
                    ? "border-2 border-accent bg-accent-soft px-2.5 py-2"
                    : isLive
                      ? "border-2 border-rule-strong bg-surface-elevated px-2.5 py-2"
                      : "border border-rule bg-surface hover:bg-surface-elevated px-2.5 py-2";

              return (
                <div
                  key={session.filePath}
                  role="listitem"
                  className={`group relative flex flex-col gap-1 theme-interactive ${rowClass}`}
                >
                  <div className="flex items-start justify-between gap-1.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => void openPreview(session.filePath)}
                      aria-current={isPreviewed ? "true" : undefined}
                      title={
                        isLive
                          ? `${title} (Active live session — click to return to Live Chat)`
                          : `${title} — click to inspect read-only`
                      }
                      className="flex-1 min-w-0 text-left focus-visible:outline-none"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          aria-hidden="true"
                          className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                            isLive
                              ? "bg-status-success"
                              : isPreviewed
                                ? "bg-accent"
                                : "border border-rule-strong bg-surface"
                          }`}
                        />
                        <span
                          className={`text-caption font-medium truncate ${
                            isPreviewed
                              ? "text-accent"
                              : isLive
                                ? "text-ink"
                                : "text-ink-soft group-hover:text-ink"
                          }`}
                        >
                          {title}
                        </span>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {isLive && (
                        <span
                          className={`px-1 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] ${
                            isSynthwave
                              ? "rounded-control border border-status-success text-status-success"
                              : isVogue
                                ? "border border-ink text-ink"
                                : "bg-status-success text-status-success-ink"
                          }`}
                        >
                          LIVE
                        </span>
                      )}
                      {!isLive && isPreviewed && (
                        <span
                          className={`px-1 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] ${
                            isSynthwave
                              ? "rounded-control border border-accent text-accent"
                              : isVogue
                                ? "border border-accent text-accent"
                                : "bg-accent text-accent-ink"
                          }`}
                        >
                          VIEW
                        </span>
                      )}
                      {!isLive && (
                        <button
                          type="button"
                          disabled={isStreaming || resumingPath !== null}
                          onClick={(e) => {
                            e.stopPropagation();
                            void resumeSession(session.filePath);
                          }}
                          title="Resume this session in Pi (switch_session)"
                          className={`px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] theme-interactive ${
                            isPreviewed
                              ? "opacity-100"
                              : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
                          } ${
                            isStreaming || resumingPath !== null
                              ? "border border-rule bg-surface-subtle text-ink-muted cursor-not-allowed"
                              : isSynthwave
                                ? "rounded-control border border-accent bg-surface text-accent hover:bg-accent hover:text-accent-ink"
                                : isVogue
                                  ? "border border-ink bg-surface text-ink hover:bg-ink hover:text-accent-ink"
                                  : "border border-rule bg-surface-elevated text-ink hover:bg-ink hover:text-accent-ink"
                          }`}
                        >
                          {isResuming ? "…" : "RESUME"}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Metadata Line */}
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => void openPreview(session.filePath)}
                    className="w-full text-left flex items-center justify-between gap-2 font-mono text-label text-ink-muted pl-3 min-w-0"
                  >
                    <span className={scope === "all" ? "truncate min-w-0" : "shrink-0 whitespace-nowrap"}>
                      {relTime}
                      {" · "}
                      {session.messageCount}m
                      {session.branchCount > 1 ? ` · ${session.branchCount}br` : ""}
                      {scope === "all" && session.cwd !== activeCwd
                        ? ` · ${formatLastTwoSegments(session.cwd)}`
                        : ""}
                    </span>
                    {session.model && (
                      <span className="truncate min-w-0 text-right opacity-80">{session.model}</span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}
    </section>
  );
}
