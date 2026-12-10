import { usePiStore } from "../../store/usePiStore";

export function ProcessExitBanner() {
  const processExitInfo = usePiStore((s) => s.processExitInfo);
  const rpcError = usePiStore((s) => s.rpcError);
  const restartPi = usePiStore((s) => s.restartPi);
  const clearRpcError = usePiStore((s) => s.clearRpcError);

  return (
    <>
      {processExitInfo && (
        <div
          role="alert"
          className="shrink-0 bg-red text-accent-ink border-b-2 border-line-strong px-4 py-2.5 flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              aria-hidden="true"
              className="inline-block w-3 h-3 rounded-full bg-elevated border border-line shrink-0"
            />
            <span className="bauhaus-label text-label shrink-0">PI PROCESS EXITED UNEXPECTEDLY</span>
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
            className="px-3.5 py-1 bg-elevated text-jet border-2 border-line-strong bauhaus-label text-label hover:bg-jet hover:text-accent-ink bauhaus-interactive shrink-0"
          >
            RESTART
          </button>
        </div>
      )}

      {rpcError && (
        <div
          role="alert"
          className="shrink-0 bg-red text-accent-ink border-b-2 border-line-strong px-4 py-2 flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="bauhaus-label text-label shrink-0">RPC ERROR</span>
            <span className="font-mono text-caption truncate" title={rpcError}>
              {rpcError}
            </span>
          </div>
          <button
            type="button"
            onClick={clearRpcError}
            className="px-2 py-0.5 bg-elevated text-jet border border-line bauhaus-label text-label hover:bg-jet hover:text-accent-ink bauhaus-interactive shrink-0"
          >
            DISMISS
          </button>
        </div>
      )}
    </>
  );
}
