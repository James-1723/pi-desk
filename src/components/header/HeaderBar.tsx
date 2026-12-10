import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { isTauriRuntime } from "../../pi/transport";
import { usePiStore } from "../../store/usePiStore";
import { formatCompactNumber, formatLastTwoSegments } from "../../utils/pathFormat";

interface HeaderBarProps {
  onPickDirectoryRef?: React.MutableRefObject<(() => Promise<void>) | null>;
}

export function HeaderBar({ onPickDirectoryRef }: HeaderBarProps) {
  const connectionStatus = usePiStore((s) => s.connectionStatus);
  const transportMode = usePiStore((s) => s.transportMode);
  const tauriAvailable = usePiStore((s) => s.tauriAvailable);
  const cwd = usePiStore((s) => s.cwd);
  const recentCwds = usePiStore((s) => s.recentCwds);
  const models = usePiStore((s) => s.models);
  const currentModel = usePiStore((s) => s.currentModel);
  const stats = usePiStore((s) => s.stats);
  const sidebarOpen = usePiStore((s) => s.sidebarOpen);
  const isStreaming = usePiStore((s) => s.isStreaming);

  const switchCwd = usePiStore((s) => s.switchCwd);
  const selectModel = usePiStore((s) => s.selectModel);
  const switchMode = usePiStore((s) => s.switchMode);
  const toggleSidebar = usePiStore((s) => s.toggleSidebar);
  const setSettingsOpen = usePiStore((s) => s.setSettingsOpen);

  const [cwdMenuOpen, setCwdMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const cwdMenuRef = useRef<HTMLDivElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);

  const handleBrowseFolder = async () => {
    setCwdMenuOpen(false);
    if (isTauriRuntime()) {
      try {
        const selected = await openDialog({
          directory: true,
          multiple: false,
          defaultPath: cwd,
          title: "Select Working Directory for Pi",
        });
        if (typeof selected === "string" && selected.trim()) {
          await switchCwd(selected);
        }
      } catch {
        // User cancelled or dialog unavailable
      }
      return;
    }
    const entered = window.prompt("Enter working directory path (Mock / Browser mode):", cwd);
    if (entered && entered.trim()) {
      await switchCwd(entered.trim());
    }
  };

  useEffect(() => {
    if (onPickDirectoryRef) {
      onPickDirectoryRef.current = handleBrowseFolder;
    }
  });

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      if (cwdMenuRef.current && !cwdMenuRef.current.contains(e.target as Node)) {
        setCwdMenuOpen(false);
      }
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, []);

  // Status dot color strictly follows Bauhaus semantics:
  // running/connecting/streaming = yellow (blinking), connected = blue, error/not_found/exited = red
  const isRunningState =
    connectionStatus === "connecting" || connectionStatus === "streaming" || isStreaming;
  const isErrorState =
    connectionStatus === "error" ||
    connectionStatus === "not_found" ||
    connectionStatus === "exited";
  const dotColorClass = isErrorState
    ? "bg-red"
    : isRunningState
      ? "bg-yellow animate-bauhaus-blink"
      : connectionStatus === "connected"
        ? "bg-blue"
        : "bg-jet";

  const statusText = isErrorState
    ? connectionStatus === "not_found"
      ? "NO PI"
      : connectionStatus === "exited"
        ? "EXITED"
        : "ERROR"
    : isRunningState
      ? connectionStatus === "connecting"
        ? "BOOT"
        : "RUN"
      : connectionStatus === "connected"
        ? "LIVE"
        : "IDLE";

  // Context window telemetry
  const contextTokens = stats?.contextUsage?.tokens ?? 0;
  const contextWindow = stats?.contextUsage?.contextWindow ?? currentModel?.contextWindow ?? 200_000;
  const contextPercent =
    stats?.contextUsage?.percent ??
    (contextWindow > 0 ? Math.min(100, Math.round((contextTokens / contextWindow) * 1000) / 10) : 0);
  const totalTokens = stats?.tokens?.total ?? 0;

  // Threshold colors: <=80% blue, >80% yellow, >95% red
  const barColorClass =
    contextPercent > 95 ? "bg-red" : contextPercent > 80 ? "bg-yellow" : "bg-blue";

  return (
    <header
      data-tauri-drag-region
      className="h-12 shrink-0 bg-paper border-b-2 border-line-strong flex items-stretch select-none z-30 min-w-0"
    >
      {/* Left traffic-light inset (macOS Tauri) + sidebar toggle + brand mark */}
      <div
        data-tauri-drag-region
        className={`${
          tauriAvailable ? "pl-[84px]" : "pl-3"
        } pr-3 border-r-2 border-line-strong flex items-center gap-2 shrink-0`}
      >
        <button
          type="button"
          onClick={toggleSidebar}
          aria-expanded={sidebarOpen}
          aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
          title="Toggle Sidebar (⌘B)"
          className="h-7 px-2 border border-line bg-elevated text-jet bauhaus-label text-label hover:bg-jet hover:text-accent-ink bauhaus-interactive"
        >
          {sidebarOpen ? "◀" : "▶"}
        </button>

        {/* Bauhaus status circle */}
        <span
          className={`inline-block w-3 h-3 rounded-full border border-line shrink-0 ${dotColorClass}`}
          title={`Status: ${statusText}`}
          aria-hidden="true"
        />

        <span
          data-tauri-drag-region
          className="bauhaus-heading text-h3 text-jet"
        >
          LUTHER
        </span>

        <span
          role="status"
          aria-live="polite"
          className={`px-1.5 py-0.5 text-label bauhaus-label border border-line ${
            isErrorState
              ? "bg-red text-accent-ink"
              : isRunningState
                ? "bg-yellow text-jet"
                : "bg-blue text-accent-ink"
          }`}
        >
          {statusText}
        </span>
      </div>

      {/* Working Directory Picker */}
      <div ref={cwdMenuRef} className="relative flex items-stretch border-r-2 border-line-strong min-w-0">
        <button
          type="button"
          onClick={() => void handleBrowseFolder()}
          title={`Working directory: ${cwd} (Click to browse, ⌘O)`}
          className="px-2.5 sm:px-3 flex items-center gap-2 bg-paper text-jet hover:bg-jet hover:text-accent-ink bauhaus-interactive min-w-0"
        >
          <span className="bauhaus-label text-label hidden md:inline shrink-0">CWD</span>
          <span className="font-mono text-caption sm:text-mono max-w-[110px] sm:max-w-[180px] truncate">
            {formatLastTwoSegments(cwd)}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setCwdMenuOpen((o) => !o)}
          aria-expanded={cwdMenuOpen}
          aria-haspopup="menu"
          aria-label="Recent directories"
          title="Recent Directories"
          className="px-2 border-l border-line bg-paper text-jet bauhaus-label text-label hover:bg-jet hover:text-accent-ink bauhaus-interactive shrink-0"
        >
          ▾
        </button>

        {cwdMenuOpen && (
          <div
            role="menu"
            aria-label="Recent working directories"
            className="absolute left-0 top-full mt-[-2px] w-80 max-w-[calc(100vw-1rem)] bg-elevated border-2 border-line-strong z-50"
          >
            <div className="px-3 py-1.5 bg-jet text-accent-ink bauhaus-label text-label flex items-center justify-between">
              <span>RECENT DIRECTORIES (MAX 5)</span>
              <button
                type="button"
                onClick={() => void handleBrowseFolder()}
                className="px-1.5 py-0.5 bg-blue text-accent-ink hover:bg-elevated hover:text-jet bauhaus-interactive"
              >
                BROWSE…
              </button>
            </div>
            <div className="divide-y divide-line">
              {recentCwds.map((dir) => (
                <button
                  key={dir}
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    setCwdMenuOpen(false);
                    void switchCwd(dir);
                  }}
                  className={`w-full text-left px-3 py-2 font-mono text-caption truncate block bauhaus-interactive ${
                    dir === cwd
                      ? "bg-blue text-accent-ink font-bold"
                      : "bg-elevated text-jet hover:bg-jet hover:text-accent-ink"
                  }`}
                  title={dir}
                >
                  {dir}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Model Switcher */}
      <div ref={modelMenuRef} className="relative flex items-stretch border-r-2 border-line-strong min-w-0">
        <button
          type="button"
          onClick={() => setModelMenuOpen((o) => !o)}
          aria-expanded={modelMenuOpen}
          aria-haspopup="menu"
          className="px-2.5 sm:px-3 flex items-center gap-2 bg-paper text-jet hover:bg-jet hover:text-accent-ink bauhaus-interactive min-w-0"
          title="Switch LLM Model (set_model)"
        >
          <span className="bauhaus-label text-label hidden md:inline shrink-0">MODEL</span>
          <span className="font-mono text-caption sm:text-mono max-w-[100px] sm:max-w-[180px] truncate">
            {currentModel ? currentModel.name : "UNSET"}
          </span>
          <span className="bauhaus-label text-label shrink-0" aria-hidden="true">▾</span>
        </button>

        {modelMenuOpen && (
          <div
            role="menu"
            aria-label="Available models"
            className="absolute left-0 top-full mt-[-2px] w-80 max-w-[calc(100vw-1rem)] bg-elevated border-2 border-line-strong z-50 max-h-80 overflow-y-auto"
          >
            <div className="px-3 py-1.5 bg-jet text-accent-ink bauhaus-label text-label">
              AVAILABLE MODELS ({models.length})
            </div>
            {models.length === 0 ? (
              <div className="px-3 py-3 font-mono text-caption text-ink-soft">
                No models returned by get_available_models.
              </div>
            ) : (
              <div className="divide-y divide-line">
                {models.map((m) => {
                  const isActive =
                    currentModel?.id === m.id && currentModel?.provider === m.provider;
                  return (
                    <button
                      key={`${m.provider}/${m.id}`}
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setModelMenuOpen(false);
                        void selectModel(m.provider, m.id);
                      }}
                      className={`group w-full text-left px-3 py-2 flex flex-col gap-0.5 bauhaus-interactive ${
                        isActive
                          ? "bg-blue text-accent-ink"
                          : "bg-elevated text-jet hover:bg-jet hover:text-accent-ink"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="bauhaus-label text-caption truncate">{m.name}</span>
                        <span className="font-mono text-label shrink-0">
                          {formatCompactNumber(m.contextWindow)} CTX
                        </span>
                      </div>
                      <span
                        className={`font-mono text-label truncate ${
                          isActive
                            ? "text-accent-ink"
                            : "text-ink-muted group-hover:text-accent-ink"
                        }`}
                      >
                        {m.provider} / {m.id}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Draggable Spacer */}
      <div data-tauri-drag-region className="flex-1 min-w-0" />

      {/* Token & Context Window Telemetry */}
      <div
        data-tauri-drag-region
        className="hidden lg:flex px-3 border-l-2 border-line-strong items-center gap-3 shrink-0"
        title={`Session Total: ${totalTokens.toLocaleString()} tokens | Context: ${contextTokens.toLocaleString()} / ${contextWindow.toLocaleString()} (${contextPercent}%)`}
      >
        <div className="flex flex-col justify-center gap-1 min-w-[155px]">
          <div className="flex items-baseline justify-between gap-2">
            <span className="bauhaus-label text-label">CTX {contextPercent.toFixed(0)}%</span>
            <span className="font-mono text-label font-medium text-ink-soft">
              {formatCompactNumber(contextTokens)}/{formatCompactNumber(contextWindow)}
            </span>
          </div>
          {/* Geometric square progress bar */}
          <div
            role="progressbar"
            aria-label="Context window usage"
            aria-valuenow={Math.round(contextPercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="w-full h-2 border border-line bg-surface overflow-hidden"
          >
            <div
              className={`h-full transition-[width] duration-taste ease-taste ${barColorClass}`}
              style={{ width: `${Math.min(100, Math.max(2, contextPercent))}%` }}
            />
          </div>
        </div>

        <div className="hidden xl:flex flex-col justify-center border-l border-line pl-3">
          <span className="bauhaus-label text-label text-ink-muted">TOKENS</span>
          <span className="font-mono text-label">{formatCompactNumber(totalTokens)}</span>
        </div>
      </div>

      {/* Transport Mode Badge + Manual Switcher */}
      <div className="hidden sm:flex border-l-2 border-line-strong items-stretch shrink-0">
        {transportMode === "mock" && (
          <div className="px-2.5 bg-yellow text-jet bauhaus-label text-label flex items-center border-r border-line">
            MOCK
          </div>
        )}
        <button
          type="button"
          onClick={() => void switchMode(transportMode === "tauri" ? "mock" : "tauri")}
          disabled={!tauriAvailable && transportMode === "mock"}
          title={
            tauriAvailable
              ? `Switch to ${transportMode === "tauri" ? "MOCK" : "TAURI"} transport`
              : "Browser preview — Tauri RPC backend requires macOS desktop app"
          }
          className={`px-2.5 bauhaus-label text-label bauhaus-interactive ${
            !tauriAvailable && transportMode === "mock"
              ? "bg-surface text-ink-muted cursor-not-allowed"
              : "bg-paper text-jet hover:bg-jet hover:text-accent-ink"
          }`}
        >
          {transportMode === "tauri" ? "→ MOCK" : tauriAvailable ? "→ RPC" : "WEB"}
        </button>
      </div>

      {/* Settings Button */}
      <button
        type="button"
        onClick={() => setSettingsOpen(true)}
        aria-label="Open Pi executable settings"
        title="Pi Executable Settings (⌘,)"
        className="px-3 border-l-2 border-line-strong bg-paper text-jet bauhaus-label text-label hover:bg-jet hover:text-accent-ink bauhaus-interactive shrink-0"
      >
        CFG
      </button>
    </header>
  );
}
