import { usePiStore } from "../../store/usePiStore";
import { useTheme } from "../../styles/theme";

export function PiNotFoundView() {
  const { isVogue, isSynthwave } = useTheme();
  const piPathInfo = usePiStore((s) => s.piPathInfo);
  const setSettingsOpen = usePiStore((s) => s.setSettingsOpen);
  const useMockModeFromEmptyState = usePiStore((s) => s.useMockModeFromEmptyState);

  if (isSynthwave) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto theme-perspective-grid flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-xl rounded-control border border-rule-strong bg-surface-raised p-8 flex flex-col gap-5">
          <div className="flex items-center gap-2">
            <span
              className="inline-block w-2 h-2 rounded-full bg-status-error theme-glow"
              aria-hidden="true"
            />
            <span className="theme-label text-status-error">ERROR · PI_NOT_FOUND</span>
          </div>

          <h1 className="theme-display-heavy text-[28px] leading-tight text-ink theme-glow-text m-0">
            PI BINARY NOT FOUND
          </h1>

          <p className="text-body text-ink-soft leading-relaxed m-0">
            Luther probed your login shell{" "}
            <span className="font-mono text-mono text-ink">PATH</span> along with{" "}
            <span className="font-mono text-mono text-ink">/opt/homebrew/bin</span>,{" "}
            <span className="font-mono text-mono text-ink">/usr/local/bin</span>,{" "}
            <span className="font-mono text-mono text-ink">~/.volta/bin</span>,{" "}
            <span className="font-mono text-mono text-ink">~/.local/bin</span>, and{" "}
            <span className="font-mono text-mono text-ink">~/.nvm/versions/node/*/bin</span>, but
            could not locate an executable{" "}
            <span className="font-mono text-mono text-ink">pi</span>.
          </p>

          {piPathInfo?.customPath && (
            <div className="pl-3.5 py-2 rounded-control border-l-2 border-status-error bg-surface font-mono text-caption text-status-error">
              Configured custom path not executable: {piPathInfo.customPath}
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="px-5 py-2.5 rounded-control border border-accent bg-surface text-ink theme-label hover:bg-accent hover:text-accent-ink theme-glow theme-interactive"
            >
              SPECIFY PI PATH
            </button>
            <button
              type="button"
              onClick={() => void useMockModeFromEmptyState()}
              className="px-5 py-2.5 rounded-control border border-rule-strong bg-surface text-ink theme-label hover:border-status-success hover:text-status-success theme-interactive"
            >
              USE MOCK MODE
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isVogue) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto bg-surface flex items-center justify-center p-8 sm:p-14">
        <div className="w-full max-w-xl border-t border-b border-rule py-10 flex flex-col gap-6">
          <div className="flex items-center gap-2">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-status-error" aria-hidden="true" />
            <span className="theme-label text-status-error">ERROR · PI_NOT_FOUND</span>
          </div>

          <h1 className="font-display text-display text-ink font-normal m-0">
            Pi binary <em className="italic">not found</em>
          </h1>

          <p className="text-body text-ink-soft leading-relaxed m-0">
            Luther probed your login shell <span className="font-mono text-mono text-ink">PATH</span>{" "}
            along with <span className="font-mono text-mono text-ink">/opt/homebrew/bin</span>,{" "}
            <span className="font-mono text-mono text-ink">/usr/local/bin</span>,{" "}
            <span className="font-mono text-mono text-ink">~/.volta/bin</span>,{" "}
            <span className="font-mono text-mono text-ink">~/.local/bin</span>, and{" "}
            <span className="font-mono text-mono text-ink">~/.nvm/versions/node/*/bin</span>, but
            could not locate an executable <span className="font-mono text-mono text-ink">pi</span>.
          </p>

          {piPathInfo?.customPath && (
            <div className="pl-3.5 py-2 border-l border-status-error bg-surface-subtle font-mono text-caption text-status-error">
              Configured custom path not executable: {piPathInfo.customPath}
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="px-5 py-2.5 border border-ink bg-ink text-accent-ink theme-label hover:bg-accent hover:border-accent theme-interactive"
            >
              SPECIFY PI PATH
            </button>
            <button
              type="button"
              onClick={() => void useMockModeFromEmptyState()}
              className="px-5 py-2.5 border border-rule-strong bg-surface text-ink theme-label hover:border-ink hover:bg-ink hover:text-accent-ink theme-interactive"
            >
              USE MOCK MODE
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-surface flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-2xl border-2 border-rule-strong bg-surface-elevated">
        <div className="grid grid-cols-1 sm:grid-cols-12 border-b-2 border-rule-strong">
          <div className="sm:col-span-5 p-6 sm:p-8 border-b-2 sm:border-b-0 sm:border-r-2 border-rule-strong bg-surface-subtle flex items-center justify-center">
            <svg width="150" height="150" viewBox="0 0 150 150" aria-hidden="true">
              <rect
                x="4"
                y="4"
                width="142"
                height="142"
                fill="var(--surface)"
                stroke="var(--ink)"
                strokeWidth="3"
              />
              <circle
                cx="75"
                cy="75"
                r="52"
                fill="var(--status-error)"
                stroke="var(--ink)"
                strokeWidth="3"
              />
              <line x1="4" y1="75" x2="146" y2="75" stroke="var(--ink)" strokeWidth="2" />
              <line x1="75" y1="4" x2="75" y2="146" stroke="var(--ink)" strokeWidth="2" />
            </svg>
          </div>

          <div className="sm:col-span-7 p-6 flex flex-col justify-center gap-3">
            <span className="inline-block self-start px-2 py-0.5 bg-status-error text-status-error-ink border border-rule theme-label">
              ERR · PI_NOT_FOUND
            </span>
            <h1 className="theme-heading text-h1 text-ink">PI BINARY NOT FOUND</h1>
            <p className="text-body text-ink-soft leading-relaxed">
              Luther probed your login shell <span className="font-mono text-mono text-ink">PATH</span> along
              with <span className="font-mono text-mono text-ink">/opt/homebrew/bin</span>,{" "}
              <span className="font-mono text-mono text-ink">/usr/local/bin</span>,{" "}
              <span className="font-mono text-mono text-ink">~/.volta/bin</span>,{" "}
              <span className="font-mono text-mono text-ink">~/.local/bin</span>, and{" "}
              <span className="font-mono text-mono text-ink">~/.nvm/versions/node/*/bin</span>, but could not
              locate an executable <span className="font-mono text-mono font-bold text-ink">pi</span>.
            </p>
            {piPathInfo?.customPath && (
              <div className="p-2 border border-rule bg-surface-subtle font-mono text-caption text-ink">
                Configured custom path not executable: <strong>{piPathInfo.customPath}</strong>
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y-2 sm:divide-y-0 sm:divide-x-2 divide-rule-strong">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="py-4 px-5 bg-accent text-accent-ink theme-label text-body hover:bg-ink hover:text-accent-ink theme-interactive"
          >
            SPECIFY PI PATH
          </button>
          <button
            type="button"
            onClick={() => void useMockModeFromEmptyState()}
            className="py-4 px-5 bg-status-running text-status-running-ink theme-label text-body hover:bg-ink hover:text-accent-ink theme-interactive"
          >
            USE MOCK MODE
          </button>
        </div>
      </div>
    </div>
  );
}
