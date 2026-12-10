import { usePiStore } from "../../store/usePiStore";

export function PiNotFoundView() {
  const piPathInfo = usePiStore((s) => s.piPathInfo);
  const setSettingsOpen = usePiStore((s) => s.setSettingsOpen);
  const useMockModeFromEmptyState = usePiStore((s) => s.useMockModeFromEmptyState);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-paper flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-2xl border-2 border-line-strong bg-elevated">
        <div className="grid grid-cols-1 sm:grid-cols-12 border-b-2 border-line-strong">
          {/* Large Bauhaus Red Circle Block */}
          <div className="sm:col-span-5 p-6 sm:p-8 border-b-2 sm:border-b-0 sm:border-r-2 border-line-strong bg-surface flex items-center justify-center">
            <svg width="150" height="150" viewBox="0 0 150 150" aria-hidden="true">
              <rect
                x="4"
                y="4"
                width="142"
                height="142"
                fill="var(--taste-ground)"
                stroke="var(--taste-ink)"
                strokeWidth="3"
              />
              <circle
                cx="75"
                cy="75"
                r="52"
                fill="var(--taste-danger)"
                stroke="var(--taste-ink)"
                strokeWidth="3"
              />
              <line x1="4" y1="75" x2="146" y2="75" stroke="var(--taste-ink)" strokeWidth="2" />
              <line x1="75" y1="4" x2="75" y2="146" stroke="var(--taste-ink)" strokeWidth="2" />
            </svg>
          </div>

          {/* Copy Block */}
          <div className="sm:col-span-7 p-6 flex flex-col justify-center gap-3">
            <span className="inline-block self-start px-2 py-0.5 bg-red text-accent-ink border border-line bauhaus-label text-label">
              ERR · PI_NOT_FOUND
            </span>
            <h1 className="bauhaus-heading text-h1 text-jet">PI BINARY NOT FOUND</h1>
            <p className="text-body text-ink-soft leading-relaxed">
              Luther probed your login shell <span className="font-mono text-mono text-jet">PATH</span> along
              with <span className="font-mono text-mono text-jet">/opt/homebrew/bin</span>,{" "}
              <span className="font-mono text-mono text-jet">/usr/local/bin</span>,{" "}
              <span className="font-mono text-mono text-jet">~/.volta/bin</span>,{" "}
              <span className="font-mono text-mono text-jet">~/.local/bin</span>, and{" "}
              <span className="font-mono text-mono text-jet">~/.nvm/versions/node/*/bin</span>, but could not
              locate an executable <span className="font-mono text-mono font-bold text-jet">pi</span>.
            </p>
            {piPathInfo?.customPath && (
              <div className="p-2 border border-line bg-surface font-mono text-caption text-jet">
                Configured custom path not executable: <strong>{piPathInfo.customPath}</strong>
              </div>
            )}
          </div>
        </div>

        {/* Two Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y-2 sm:divide-y-0 sm:divide-x-2 divide-line-strong">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="py-4 px-5 bg-blue text-accent-ink bauhaus-label text-body hover:bg-jet hover:text-accent-ink bauhaus-interactive"
          >
            SPECIFY PI PATH
          </button>
          <button
            type="button"
            onClick={() => void useMockModeFromEmptyState()}
            className="py-4 px-5 bg-yellow text-jet bauhaus-label text-body hover:bg-jet hover:text-accent-ink bauhaus-interactive"
          >
            USE MOCK MODE
          </button>
        </div>
      </div>
    </div>
  );
}
