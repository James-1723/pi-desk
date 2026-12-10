import { usePiStore } from "../../store/usePiStore";
import { useTheme } from "../../styles/theme";

export function ProcessExitBanner() {
  const { isVogue, isSynthwave } = useTheme();
  const processExitInfo = usePiStore((s) => s.processExitInfo);
  const rpcError = usePiStore((s) => s.rpcError);
  const restartPi = usePiStore((s) => s.restartPi);
  const clearRpcError = usePiStore((s) => s.clearRpcError);

  if (isSynthwave) {
    return (
      <>
        {processExitInfo && (
          <div
            role="alert"
            className="shrink-0 bg-surface-raised text-status-error border-b border-status-error px-5 py-2.5 flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                aria-hidden="true"
                className="inline-block w-2 h-2 rounded-full bg-status-error theme-glow shrink-0"
              />
              <span className="theme-heading text-[11px] text-status-error shrink-0">
                PI PROCESS EXITED UNEXPECTEDLY
              </span>
              <span className="font-mono text-caption text-ink-soft truncate">
                {processExitInfo.code !== null
                  ? `exit code ${processExitInfo.code}`
                  : processExitInfo.signal !== null
                    ? `signal ${processExitInfo.signal}`
                    : "unknown exit status"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void restartPi()}
              className="px-3 py-1 rounded-control border border-status-error bg-surface text-status-error theme-label hover:bg-status-error hover:text-status-error-ink theme-glow theme-interactive shrink-0"
            >
              RESTART
            </button>
          </div>
        )}

        {rpcError && (
          <div
            role="alert"
            className="shrink-0 bg-surface-raised text-status-error border-b border-status-error px-5 py-2.5 flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className="inline-block w-2 h-2 rounded-full bg-status-error theme-glow shrink-0"
              />
              <span className="theme-heading text-[11px] text-status-error shrink-0">
                RPC ERROR
              </span>
              <span className="font-mono text-caption text-ink-soft truncate" title={rpcError}>
                {rpcError}
              </span>
            </div>
            <button
              type="button"
              onClick={clearRpcError}
              className="px-2.5 py-0.5 rounded-control border border-status-error bg-surface text-status-error theme-label hover:bg-status-error hover:text-status-error-ink theme-interactive shrink-0"
            >
              DISMISS
            </button>
          </div>
        )}
      </>
    );
  }

  if (isVogue) {
    return (
      <>
        {processExitInfo && (
          <div
            role="alert"
            className="shrink-0 bg-surface text-status-error border-b border-status-error px-6 py-2.5 flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                aria-hidden="true"
                className="inline-block w-1.5 h-1.5 rounded-full bg-status-error shrink-0"
              />
              <span className="theme-label text-status-error shrink-0">
                PI PROCESS EXITED UNEXPECTEDLY
              </span>
              <span className="font-mono text-caption text-ink-soft truncate">
                {processExitInfo.code !== null
                  ? `exit code ${processExitInfo.code}`
                  : processExitInfo.signal !== null
                    ? `signal ${processExitInfo.signal}`
                    : "unknown exit status"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void restartPi()}
              className="px-3 py-1 border border-status-error bg-surface text-status-error theme-label hover:bg-status-error hover:text-status-error-ink theme-interactive shrink-0"
            >
              RESTART
            </button>
          </div>
        )}

        {rpcError && (
          <div
            role="alert"
            className="shrink-0 bg-surface text-status-error border-b border-status-error px-6 py-2.5 flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className="inline-block w-1.5 h-1.5 rounded-full bg-status-error shrink-0"
              />
              <span className="theme-label text-status-error shrink-0">RPC ERROR</span>
              <span className="font-mono text-caption text-ink-soft truncate" title={rpcError}>
                {rpcError}
              </span>
            </div>
            <button
              type="button"
              onClick={clearRpcError}
              className="px-2.5 py-0.5 border border-status-error bg-surface text-status-error theme-label hover:bg-status-error hover:text-status-error-ink theme-interactive shrink-0"
            >
              DISMISS
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      {processExitInfo && (
        <div
          role="alert"
          className="shrink-0 bg-status-error text-status-error-ink border-b-2 border-rule-strong px-4 py-2.5 flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              aria-hidden="true"
              className="inline-block w-3 h-3 rounded-full bg-surface-elevated border border-rule shrink-0"
            />
            <span className="theme-label shrink-0">PI PROCESS EXITED UNEXPECTEDLY</span>
            <span className="font-mono text-caption truncate">
              {processExitInfo.code !== null
                ? `exit code ${processExitInfo.code}`
                : processExitInfo.signal !== null
                  ? `signal ${processExitInfo.signal}`
                  : "unknown exit status"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void restartPi()}
            className="px-3.5 py-1 bg-surface-elevated text-ink border-2 border-rule-strong theme-label hover:bg-ink hover:text-accent-ink theme-interactive shrink-0"
          >
            RESTART
          </button>
        </div>
      )}

      {rpcError && (
        <div
          role="alert"
          className="shrink-0 bg-status-error text-status-error-ink border-b-2 border-rule-strong px-4 py-2 flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="theme-label shrink-0">RPC ERROR</span>
            <span className="font-mono text-caption truncate" title={rpcError}>
              {rpcError}
            </span>
          </div>
          <button
            type="button"
            onClick={clearRpcError}
            className="px-2 py-0.5 bg-surface-elevated text-ink border border-rule theme-label hover:bg-ink hover:text-accent-ink theme-interactive shrink-0"
          >
            DISMISS
          </button>
        </div>
      )}
    </>
  );
}
