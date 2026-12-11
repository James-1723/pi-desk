import { useMemo } from "react";
import { usePiStore } from "../../store/usePiStore";
import { useSessionHistoryStore } from "../../store/useSessionHistoryStore";
import { useTheme } from "../../styles/theme";
import {
  formatCompactNumber,
  formatDateTimeShort,
  formatLastTwoSegments,
} from "../../utils/pathFormat";
import { buildBranchView } from "../../utils/sessionNormalize";
import { AssistantMessageBlock } from "../chat/AssistantMessageBlock";
import { UserMessageBlock } from "../chat/UserMessageBlock";

export function SessionPreviewPane() {
  const { isVogue, isSynthwave } = useTheme();
  const activeCwd = usePiStore((s) => s.cwd);
  const isStreaming = usePiStore((s) => s.isStreaming);
  const connectionStatus = usePiStore((s) => s.connectionStatus);

  const previewSession = useSessionHistoryStore((s) => s.previewSession);
  const previewLeafId = useSessionHistoryStore((s) => s.previewLeafId);
  const previewLoading = useSessionHistoryStore((s) => s.previewLoading);
  const previewError = useSessionHistoryStore((s) => s.previewError);
  const resumingPath = useSessionHistoryStore((s) => s.resumingPath);

  const resetPreviewLeaf = useSessionHistoryStore((s) => s.resetPreviewLeaf);
  const clearPreview = useSessionHistoryStore((s) => s.clearPreview);
  const resumeSession = useSessionHistoryStore((s) => s.resumeSession);

  const branchView = useMemo(() => {
    if (!previewSession) return null;
    return buildBranchView(previewSession.entries, previewLeafId);
  }, [previewSession, previewLeafId]);

  if (previewLoading) {
    return (
      <section
        aria-label="Loading historical session"
        className="flex-1 min-h-0 flex flex-col bg-surface overflow-hidden"
      >
        <div
          className={`shrink-0 px-6 py-3 flex items-center justify-between gap-3 ${
            isSynthwave
              ? "border-b border-rule-strong bg-surface-raised"
              : isVogue
                ? "border-b border-rule bg-surface"
                : "border-b-2 border-rule-strong bg-surface-subtle"
          }`}
        >
          <span className="theme-label text-ink-muted">HISTORY · READ-ONLY</span>
          <button
            type="button"
            onClick={clearPreview}
            className={`px-3 py-1 theme-label theme-interactive ${
              isSynthwave
                ? "rounded-control border border-rule-strong bg-surface text-ink hover:border-status-success"
                : isVogue
                  ? "border border-rule text-ink hover:border-ink"
                  : "border border-rule bg-surface-elevated text-ink hover:bg-ink hover:text-accent-ink"
            }`}
          >
            BACK TO LIVE
          </button>
        </div>
        <div className="flex-1 flex items-center justify-center p-8 font-mono text-caption text-ink-muted">
          Loading session transcript…
        </div>
      </section>
    );
  }

  if (previewError) {
    return (
      <section
        aria-label="Session preview error"
        className="flex-1 min-h-0 flex flex-col bg-surface overflow-hidden"
      >
        <div
          className={`shrink-0 px-6 py-3 flex items-center justify-between gap-3 ${
            isSynthwave
              ? "border-b border-rule-strong bg-surface-raised"
              : isVogue
                ? "border-b border-rule bg-surface"
                : "border-b-2 border-rule-strong bg-surface-subtle"
          }`}
        >
          <span className="theme-label text-status-error">HISTORY · LOAD ERROR</span>
          <button
            type="button"
            onClick={clearPreview}
            className={`px-3 py-1 theme-label theme-interactive ${
              isSynthwave
                ? "rounded-control border border-rule-strong bg-surface text-ink hover:border-status-success"
                : isVogue
                  ? "border border-rule text-ink hover:border-ink"
                  : "border border-rule bg-surface-elevated text-ink hover:bg-ink hover:text-accent-ink"
            }`}
          >
            BACK TO LIVE
          </button>
        </div>
        <div className="p-8 font-mono text-caption text-status-error">{previewError}</div>
      </section>
    );
  }

  if (!previewSession || !branchView) {
    return null;
  }

  const { summary } = previewSession;
  const title = summary.name || summary.firstUserMessage || summary.id;
  const isSnapshot = Boolean(
    previewLeafId && previewSession.leafId && previewLeafId !== previewSession.leafId
  );
  const isResuming = resumingPath === summary.filePath;
  const disconnected =
    connectionStatus === "not_found" ||
    connectionStatus === "exited" ||
    connectionStatus === "connecting";
  const canResume = !isStreaming && resumingPath === null && !disconnected;
  const displayModel = branchView.branchModel || summary.model;

  const headerContainerClass = isSynthwave
    ? "px-6 py-3.5 border-b border-rule-strong bg-surface-raised"
    : isVogue
      ? "px-6 sm:px-10 py-3.5 border-b border-rule bg-surface"
      : "px-5 py-3 border-b-2 border-rule-strong bg-surface-subtle";

  const secondaryBtnClass = isSynthwave
    ? "px-3 py-1.5 rounded-control border border-rule-strong bg-surface text-ink theme-label hover:border-status-success hover:text-status-success theme-interactive"
    : isVogue
      ? "px-3 py-1.5 border border-rule-strong bg-surface text-ink theme-label hover:border-ink hover:bg-ink hover:text-accent-ink theme-interactive"
      : "px-3 py-1.5 border-2 border-rule-strong bg-surface-elevated text-ink theme-label hover:bg-ink hover:text-accent-ink theme-interactive";

  const primaryBtnClass = canResume
    ? isSynthwave
      ? "px-3.5 py-1.5 rounded-control border border-accent bg-surface text-ink theme-label hover:bg-accent hover:text-accent-ink theme-glow theme-interactive"
      : isVogue
        ? "px-3.5 py-1.5 border border-ink bg-ink text-accent-ink theme-label hover:bg-accent hover:border-accent theme-interactive"
        : "px-3.5 py-1.5 border-2 border-rule-strong bg-accent text-accent-ink theme-label hover:bg-ink hover:text-accent-ink theme-interactive"
    : isSynthwave
      ? "px-3.5 py-1.5 rounded-control border border-rule bg-surface-subtle text-ink-muted theme-label cursor-not-allowed"
      : "px-3.5 py-1.5 border border-rule bg-surface-subtle text-ink-muted theme-label cursor-not-allowed";

  return (
    <section
      aria-label={`Read-only session review: ${title}`}
      className="flex-1 min-h-0 flex flex-col bg-surface overflow-hidden"
    >
      {/* Top Read-only Review Banner */}
      <div className={`shrink-0 flex flex-col gap-2 ${headerContainerClass}`}>
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex flex-col gap-1 min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`px-1.5 py-0.5 theme-label shrink-0 ${
                  isSynthwave
                    ? "rounded-control border border-status-success bg-surface text-status-success"
                    : isVogue
                      ? "border border-rule text-ink-muted"
                      : "border border-rule bg-ink text-accent-ink"
                }`}
              >
                HISTORY · READ-ONLY
              </span>

              {isSnapshot && (
                <span
                  className={`px-1.5 py-0.5 theme-label shrink-0 ${
                    isSynthwave
                      ? "rounded-control border border-accent bg-surface text-accent"
                      : isVogue
                        ? "border border-accent text-accent"
                        : "border border-rule bg-status-running text-status-running-ink"
                  }`}
                >
                  BRANCH SNAPSHOT
                </span>
              )}

              {isSnapshot && (
                <button
                  type="button"
                  onClick={resetPreviewLeaf}
                  className={`px-2 py-0.5 font-mono text-label theme-interactive ${
                    isSynthwave
                      ? "rounded-control border border-rule text-ink-soft hover:border-status-success hover:text-status-success"
                      : isVogue
                        ? "border border-rule text-ink-soft hover:border-ink hover:text-ink"
                        : "border border-rule bg-surface-elevated text-ink hover:bg-ink hover:text-accent-ink"
                  }`}
                >
                  RESET TO HEAD
                </button>
              )}
            </div>

            <h2
              className={
                isVogue
                  ? "font-display text-[22px] leading-snug text-ink truncate m-0"
                  : isSynthwave
                    ? "theme-heading text-[15px] leading-snug text-ink truncate m-0"
                    : "theme-heading text-h2 text-ink truncate m-0"
              }
              title={title}
            >
              {title}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!canResume}
              onClick={() => void resumeSession(summary.filePath)}
              title={
                isStreaming
                  ? "Abort or wait for active run to finish before resuming"
                  : "Resume this session via RPC switch_session"
              }
              className={primaryBtnClass}
            >
              {isResuming ? "RESUMING…" : "RESUME SESSION"}
            </button>

            <button
              type="button"
              onClick={clearPreview}
              title="Return to live Pi session (Esc)"
              className={secondaryBtnClass}
            >
              BACK TO LIVE
            </button>
          </div>
        </div>

        {/* Metadata Strip */}
        <div className="flex items-center gap-2.5 flex-wrap font-mono text-label text-ink-muted">
          <span>{formatDateTimeShort(summary.updatedAt)}</span>
          {displayModel && (
            <>
              <span aria-hidden="true">·</span>
              <span>{displayModel}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>{branchView.messages.length} msgs</span>
          {summary.totalTokens > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{formatCompactNumber(summary.totalTokens)} tok</span>
            </>
          )}
          {summary.totalCost > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>${summary.totalCost.toFixed(3)}</span>
            </>
          )}
          {summary.cwd && summary.cwd !== activeCwd && (
            <>
              <span aria-hidden="true">·</span>
              <span title={summary.cwd}>CWD: {formatLastTwoSegments(summary.cwd)}</span>
            </>
          )}
          {previewSession.skippedLines > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-status-running">
                {previewSession.skippedLines} malformed line{previewSession.skippedLines > 1 ? "s" : ""} skipped
              </span>
            </>
          )}
        </div>
      </div>

      {/* Scrollable Historical Transcript */}
      <div
        className={`flex-1 min-h-0 overflow-y-auto ${
          isSynthwave
            ? "px-6 sm:px-10 py-7 bg-surface"
            : isVogue
              ? "px-6 sm:px-12 py-8 bg-surface"
              : "px-5 py-5 bg-surface"
        }`}
      >
        {branchView.messages.length === 0 ? (
          <div className="max-w-2xl mx-auto py-12 font-mono text-caption text-ink-muted">
            No messages along this branch path. Select another node in Branch Tree or resume the session.
          </div>
        ) : (
          <div
            className={
              isSynthwave
                ? "max-w-3xl mx-auto flex flex-col gap-5 pb-10"
                : isVogue
                  ? "max-w-3xl mx-auto flex flex-col divide-y divide-rule pb-10"
                  : "max-w-4xl mx-auto flex flex-col gap-4 pb-6"
            }
          >
            {branchView.messages.map((msg) => {
              if (msg.role === "user") {
                return <UserMessageBlock key={msg.id} message={msg} />;
              }
              if (msg.role === "system") {
                const body = msg.blocks.map((b) => b.text ?? "").join("\n");
                return (
                  <div
                    key={msg.id}
                    className={`px-4 py-3 font-mono text-caption text-ink-soft whitespace-pre-wrap break-words ${
                      isSynthwave
                        ? "rounded-control border border-rule bg-surface-raised"
                        : isVogue
                          ? "border-t border-b border-rule bg-surface-subtle my-2"
                          : "border-2 border-rule-strong bg-surface-subtle"
                    }`}
                  >
                    {body}
                  </div>
                );
              }
              return (
                <AssistantMessageBlock
                  key={msg.id}
                  message={msg}
                  toolCallsMap={branchView.toolCalls}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Read-only Footer Bar */}
      <div
        className={`shrink-0 px-6 py-2.5 flex items-center justify-between gap-3 flex-wrap ${
          isSynthwave
            ? "border-t border-rule-strong bg-surface-raised"
            : isVogue
              ? "border-t border-rule bg-surface"
              : "border-t-2 border-rule-strong bg-surface-subtle"
        }`}
      >
        <span className="font-mono text-label text-ink-muted">
          {isSnapshot
            ? "Inspecting historical branch snapshot — click RESET TO HEAD or RESUME SESSION to continue."
            : "Read-only history review — click any node in Branch Tree to inspect alternate paths, or RESUME SESSION."}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!canResume}
            onClick={() => void resumeSession(summary.filePath)}
            className={primaryBtnClass}
          >
            {isResuming ? "RESUMING…" : "RESUME SESSION"}
          </button>
          <button type="button" onClick={clearPreview} className={secondaryBtnClass}>
            BACK TO LIVE
          </button>
        </div>
      </div>
    </section>
  );
}
