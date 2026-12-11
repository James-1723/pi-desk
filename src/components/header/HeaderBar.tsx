import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { isTauriRuntime } from "../../pi/transport";
import { useLayoutStore } from "../../store/useLayoutStore";
import { usePiStore } from "../../store/usePiStore";
import { useTheme, getNextTheme, type ThemeId } from "../../styles/theme";
import { formatCompactNumber, formatLastTwoSegments } from "../../utils/pathFormat";
import { SkillsMenu } from "./SkillsMenu";

interface HeaderBarProps {
  onPickDirectoryRef?: React.MutableRefObject<(() => Promise<void>) | null>;
}

const THEME_LABELS: Record<ThemeId, string> = {
  vogue: "Vogue Editorial",
  bauhaus: "Bauhaus 1923",
  synthwave: "Synthwave 1984",
};

const THEME_SHORT_LABELS: Record<ThemeId, string> = {
  vogue: "VOGUE",
  bauhaus: "BAUHAUS",
  synthwave: "SYNTH",
};

function PanelToggleIcon({
  position,
  active,
}: {
  position: "left" | "bottom" | "right";
  active: boolean;
}) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <rect x="1.25" y="1.75" width="11.5" height="10.5" stroke="currentColor" strokeWidth="1.25" />
      {position === "left" && (
        <>
          <line x1="5" y1="1.75" x2="5" y2="12.25" stroke="currentColor" strokeWidth="1.25" />
          {active && <rect x="1.75" y="2.25" width="2.75" height="9.5" fill="currentColor" />}
        </>
      )}
      {position === "bottom" && (
        <>
          <line x1="1.25" y1="8.75" x2="12.75" y2="8.75" stroke="currentColor" strokeWidth="1.25" />
          {active && <rect x="1.75" y="9.25" width="10.5" height="2.5" fill="currentColor" />}
        </>
      )}
      {position === "right" && (
        <>
          <line x1="9" y1="1.75" x2="9" y2="12.25" stroke="currentColor" strokeWidth="1.25" />
          {active && <rect x="9.5" y="2.25" width="2.75" height="9.5" fill="currentColor" />}
        </>
      )}
    </svg>
  );
}

function LayoutToggleGroup({ variant }: { variant: "vogue" | "bauhaus" | "synthwave" }) {
  const primarySidebarOpen = useLayoutStore((s) => s.primarySidebarOpen);
  const bottomPanelOpen = useLayoutStore((s) => s.bottomPanelOpen);
  const secondarySidebarOpen = useLayoutStore((s) => s.secondarySidebarOpen);
  const togglePrimarySidebar = useLayoutStore((s) => s.togglePrimarySidebar);
  const toggleBottomPanel = useLayoutStore((s) => s.toggleBottomPanel);
  const toggleSecondarySidebar = useLayoutStore((s) => s.toggleSecondarySidebar);

  const items: Array<{
    position: "left" | "bottom" | "right";
    active: boolean;
    onClick: () => void;
    label: string;
    title: string;
  }> = [
    {
      position: "left",
      active: primarySidebarOpen,
      onClick: togglePrimarySidebar,
      label: primarySidebarOpen ? "Hide primary sidebar" : "Show primary sidebar",
      title: "Toggle Primary Sidebar (⌘B)",
    },
    {
      position: "bottom",
      active: bottomPanelOpen,
      onClick: toggleBottomPanel,
      label: bottomPanelOpen ? "Hide bottom panel" : "Show bottom panel",
      title: "Toggle Bottom Panel (⌘J)",
    },
    {
      position: "right",
      active: secondarySidebarOpen,
      onClick: toggleSecondarySidebar,
      label: secondarySidebarOpen ? "Hide plan sidebar" : "Show plan sidebar",
      title: "Toggle Plan Sidebar (⌘⌥B)",
    },
  ];

  return (
    <div role="group" aria-label="Workspace panel toggles" className="flex items-center gap-1">
      {items.map((item) => {
        const btnClass =
          variant === "synthwave"
            ? item.active
              ? "h-7 w-7 rounded-control border border-status-success bg-surface-raised text-status-success theme-interactive flex items-center justify-center"
              : "h-7 w-7 rounded-control border border-rule-strong bg-surface-raised text-ink-soft hover:border-status-success hover:text-status-success theme-interactive flex items-center justify-center"
            : variant === "vogue"
              ? item.active
                ? "relative z-10 h-7 w-7 border border-ink bg-ink text-accent-ink theme-interactive flex items-center justify-center"
                : "h-7 w-7 border border-rule bg-surface text-ink-soft hover:border-ink hover:text-ink hover:z-10 theme-interactive flex items-center justify-center"
              : item.active
                ? "relative z-10 h-7 w-7 border border-rule bg-ink text-accent-ink theme-interactive flex items-center justify-center"
                : "h-7 w-7 border border-rule bg-surface-elevated text-ink hover:bg-ink hover:text-accent-ink hover:z-10 theme-interactive flex items-center justify-center";

        return (
          <button
            key={item.position}
            type="button"
            onClick={item.onClick}
            aria-pressed={item.active}
            aria-label={item.label}
            title={item.title}
            className={btnClass}
          >
            <PanelToggleIcon position={item.position} active={item.active} />
          </button>
        );
      })}
    </div>
  );
}

export function HeaderBar({ onPickDirectoryRef }: HeaderBarProps) {
  const { theme, isVogue, isSynthwave, setTheme } = useTheme();
  const nextTheme = getNextTheme(theme);
  const connectionStatus = usePiStore((s) => s.connectionStatus);
  const transportMode = usePiStore((s) => s.transportMode);
  const tauriAvailable = usePiStore((s) => s.tauriAvailable);
  const cwd = usePiStore((s) => s.cwd);
  const recentCwds = usePiStore((s) => s.recentCwds);
  const models = usePiStore((s) => s.models);
  const currentModel = usePiStore((s) => s.currentModel);
  const stats = usePiStore((s) => s.stats);
  const messagesCount = usePiStore((s) => s.messages.length);
  const isStreaming = usePiStore((s) => s.isStreaming);

  const switchCwd = usePiStore((s) => s.switchCwd);
  const selectModel = usePiStore((s) => s.selectModel);
  const switchMode = usePiStore((s) => s.switchMode);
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

  const isRunningState =
    connectionStatus === "connecting" || connectionStatus === "streaming" || isStreaming;
  const isErrorState =
    connectionStatus === "error" ||
    connectionStatus === "not_found" ||
    connectionStatus === "exited";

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
  const issueNumber = String(Math.max(1, stats?.totalMessages ?? messagesCount)).padStart(2, "0");

  // =========================================================================
  // Synthwave 1984 Outrun Header
  // - Faint 8% violet perspective grid + surface gradient background
  // - 2px pink -> violet -> cyan bottom gradient accent line
  // - Orbitron 900 title with 8px glow; status lamps yellow/cyan/pink
  // =========================================================================
  if (isSynthwave) {
    const lampClass = isErrorState
      ? "bg-status-error theme-glow"
      : isRunningState
        ? "bg-status-running animate-synthwave-pulse theme-glow-running"
        : "bg-status-success";

    const statusTextColor = isErrorState
      ? "text-status-error"
      : isRunningState
        ? "text-status-running"
        : "text-status-success";

    return (
      <header
        data-tauri-drag-region
        className="relative h-14 shrink-0 theme-perspective-grid flex items-center justify-between gap-3 select-none z-30 min-w-0"
      >
        {/* Left: Sidebar toggle + Orbitron 900 Wordmark */}
        <div
          data-tauri-drag-region
          className={`${
            tauriAvailable ? "pl-[84px]" : "pl-4"
          } flex items-center gap-3 shrink-0`}
        >
          <LayoutToggleGroup variant="synthwave" />

          <div data-tauri-drag-region className="flex items-baseline gap-2.5">
            <span
              data-tauri-drag-region
              className="theme-display-heavy text-[20px] leading-none text-ink theme-glow-text"
            >
              LUTHER
            </span>
            <span
              data-tauri-drag-region
              className="hidden sm:inline theme-label text-ink-muted"
            >
              PI DESK // 84
            </span>
          </div>
        </div>

        {/* Draggable Spacer */}
        <div data-tauri-drag-region className="flex-1 min-w-0" />

        {/* Right: Outrun Telemetry & Controls */}
        <div className="pr-4 flex items-center gap-2.5 min-w-0 shrink-0">
          {/* Status Lamp */}
          <span
            role="status"
            aria-live="polite"
            className="hidden md:inline-flex items-center gap-2 px-2 py-0.5 rounded-control border border-rule bg-surface-raised shrink-0"
            title={`Status: ${statusText}`}
          >
            <span
              className={`inline-block w-2 h-2 rounded-full shrink-0 ${lampClass}`}
              aria-hidden="true"
            />
            <span className={`theme-label ${statusTextColor}`}>{statusText}</span>
          </span>

          {/* Workspace Picker */}
          <div ref={cwdMenuRef} className="relative flex items-center min-w-0">
            <button
              type="button"
              onClick={() => void handleBrowseFolder()}
              title={`Working directory: ${cwd} (Click to browse, ⌘O)`}
              className="theme-label text-ink hover:text-status-success theme-interactive max-w-[130px] sm:max-w-[180px] truncate py-1"
            >
              {formatLastTwoSegments(cwd)}
            </button>
            <button
              type="button"
              onClick={() => setCwdMenuOpen((o) => !o)}
              aria-expanded={cwdMenuOpen}
              aria-haspopup="menu"
              aria-label="Recent directories"
              title="Recent Directories"
              className="pl-1 pr-0.5 py-1 text-ink-muted hover:text-status-success theme-interactive text-label shrink-0"
            >
              ▾
            </button>

            {cwdMenuOpen && (
              <div
                role="menu"
                aria-label="Recent working directories"
                className="absolute right-0 top-full mt-2.5 w-80 max-w-[calc(100vw-1rem)] bg-surface-raised border border-rule-strong rounded-control z-50"
              >
                <div className="px-3.5 py-2 border-b border-rule flex items-center justify-between">
                  <span className="theme-heading text-[11px] text-ink-muted">
                    RECENT WORKSPACES
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleBrowseFolder()}
                    className="theme-label text-status-success hover:text-accent theme-interactive"
                  >
                    BROWSE
                  </button>
                </div>
                <div className="divide-y divide-rule">
                  {recentCwds.map((dir) => (
                    <button
                      key={dir}
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setCwdMenuOpen(false);
                        void switchCwd(dir);
                      }}
                      className={`w-full text-left px-3.5 py-2 font-mono text-caption truncate block theme-interactive ${
                        dir === cwd
                          ? "text-status-success bg-surface-subtle"
                          : "text-ink hover:bg-surface-subtle"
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

          <span className="text-rule-strong text-label" aria-hidden="true">
            /
          </span>

          {/* Model Switcher */}
          <div ref={modelMenuRef} className="relative flex items-center min-w-0">
            <button
              type="button"
              onClick={() => setModelMenuOpen((o) => !o)}
              aria-expanded={modelMenuOpen}
              aria-haspopup="menu"
              className="flex items-center gap-1 py-1 theme-label text-ink hover:text-status-success theme-interactive min-w-0"
              title="Switch LLM Model (set_model)"
            >
              <span className="max-w-[110px] sm:max-w-[160px] truncate">
                {currentModel ? currentModel.name : "UNSET"}
              </span>
              <span className="text-ink-muted shrink-0" aria-hidden="true">
                ▾
              </span>
            </button>

            {modelMenuOpen && (
              <div
                role="menu"
                aria-label="Available models"
                className="absolute right-0 top-full mt-2.5 w-80 max-w-[calc(100vw-1rem)] bg-surface-raised border border-rule-strong rounded-control z-50 max-h-80 overflow-y-auto"
              >
                <div className="px-3.5 py-2 border-b border-rule theme-heading text-[11px] text-ink-muted">
                  MODELS · {String(models.length).padStart(2, "0")}
                </div>
                {models.length === 0 ? (
                  <div className="px-3.5 py-3 font-mono text-caption text-ink-muted">
                    No models returned by get_available_models.
                  </div>
                ) : (
                  <div className="divide-y divide-rule">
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
                          className={`w-full text-left px-3.5 py-2.5 flex flex-col gap-0.5 theme-interactive ${
                            isActive ? "bg-surface-subtle" : "hover:bg-surface-subtle"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 min-w-0">
                              <span
                                aria-hidden="true"
                                className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                                  isActive
                                    ? "bg-status-success"
                                    : "border border-rule-strong bg-surface"
                                }`}
                              />
                              <span
                                className={`theme-label truncate ${
                                  isActive ? "text-status-success" : "text-ink"
                                }`}
                              >
                                {m.name}
                              </span>
                            </span>
                            <span className="font-mono text-label text-ink-muted shrink-0">
                              {formatCompactNumber(m.contextWindow)}
                            </span>
                          </div>
                          <span className="font-mono text-label text-ink-muted truncate pl-4">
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

          <span className="text-rule-strong text-label" aria-hidden="true">
            /
          </span>

          {/* Skills Selector */}
          <SkillsMenu />

          <span className="hidden lg:inline text-rule-strong text-label" aria-hidden="true">
            /
          </span>

          {/* Compact Telemetry */}
          <span
            data-tauri-drag-region
            className="hidden lg:inline font-display font-bold text-[11px] tracking-[0.12em] text-ink-muted shrink-0"
            title={`Session Total: ${totalTokens.toLocaleString()} tokens | Context: ${contextTokens.toLocaleString()} / ${contextWindow.toLocaleString()} (${contextPercent}%)`}
          >
            CH.{issueNumber}
          </span>

          <span className="hidden sm:inline text-rule-strong text-label" aria-hidden="true">
            /
          </span>

          {/* Transport Mode */}
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            {transportMode === "mock" && (
              <span className="px-1.5 py-0.5 rounded-control border border-rule bg-surface-raised theme-label text-status-running">
                MOCK
              </span>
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
              className={`theme-label theme-interactive ${
                !tauriAvailable && transportMode === "mock"
                  ? "text-ink-muted cursor-not-allowed"
                  : "text-ink hover:text-status-success"
              }`}
            >
              {transportMode === "tauri" ? "MOCK" : tauriAvailable ? "RPC" : "WEB"}
            </button>
          </div>

          <span className="text-rule-strong text-label" aria-hidden="true">
            /
          </span>

          {/* Quick Theme Switcher */}
          <button
            type="button"
            onClick={() => void setTheme(nextTheme)}
            aria-label={`Switch theme to ${THEME_LABELS[nextTheme]}`}
            title={`Switch to ${THEME_LABELS[nextTheme]} theme`}
            className="px-2 py-0.5 rounded-control border border-rule-strong bg-surface-raised theme-label text-ink hover:border-accent hover:text-accent theme-interactive shrink-0"
          >
            ⇄ {THEME_SHORT_LABELS[nextTheme]}
          </button>

          {/* Settings Trigger */}
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open Pi executable settings"
            title="Settings (⌘,)"
            className="px-2.5 py-0.5 rounded-control border border-rule-strong bg-surface-raised theme-label text-ink hover:border-status-success hover:text-status-success theme-interactive shrink-0"
          >
            CFG
          </button>
        </div>

        {/* 2px horizontal pink -> violet -> cyan gradient accent line */}
        <div
          aria-hidden="true"
          className="absolute bottom-0 left-0 right-0 h-[2px] theme-header-accent"
        />
      </header>
    );
  }

  // =========================================================================
  // Vogue Editorial Masthead
  // =========================================================================
  if (isVogue) {
    return (
      <header
        data-tauri-drag-region
        className="relative h-16 shrink-0 bg-surface border-b border-rule flex items-center justify-between gap-4 select-none z-30 min-w-0"
      >
        {/* Left: Sidebar toggle + Editorial Display Masthead Wordmark */}
        <div
          data-tauri-drag-region
          className={`${
            tauriAvailable ? "pl-[84px]" : "pl-6"
          } flex items-center gap-4 shrink-0`}
        >
          <LayoutToggleGroup variant="vogue" />

          <div data-tauri-drag-region className="flex items-baseline gap-3">
            <span
              data-tauri-drag-region
              className="font-display text-[28px] leading-none tracking-[-0.02em] text-ink"
            >
              Luther
            </span>
            <span
              data-tauri-drag-region
              className="hidden sm:inline font-display italic text-[13px] text-ink-muted"
            >
              Pi Desk
            </span>
          </div>
        </div>

        {/* Draggable Spacer */}
        <div data-tauri-drag-region className="flex-1 min-w-0" />

        {/* Right: Single-line Editorial Metadata Bar (WORKSPACE · MODEL · NO. XX) */}
        <div className="pr-6 flex items-center gap-2.5 sm:gap-3 min-w-0 shrink-0">
          {/* Status Indicator */}
          <span
            role="status"
            aria-live="polite"
            className="hidden md:inline-flex items-center gap-1.5 shrink-0"
            title={`Status: ${statusText}`}
          >
            {isErrorState ? (
              <>
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-status-error" aria-hidden="true" />
                <span className="theme-label text-status-error">{statusText}</span>
              </>
            ) : isRunningState ? (
              <span className="font-display italic text-[13px] text-status-running tracking-normal">
                in progress
              </span>
            ) : (
              <>
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-status-success" aria-hidden="true" />
                <span className="theme-label text-ink-muted">{statusText}</span>
              </>
            )}
          </span>

          <span className="hidden md:inline text-ink-muted text-label" aria-hidden="true">
            ·
          </span>

          {/* Workspace Picker */}
          <div ref={cwdMenuRef} className="relative flex items-center min-w-0">
            <button
              type="button"
              onClick={() => void handleBrowseFolder()}
              title={`Working directory: ${cwd} (Click to browse, ⌘O)`}
              className="theme-label text-ink hover:text-accent theme-interactive max-w-[130px] sm:max-w-[190px] truncate py-1"
            >
              {formatLastTwoSegments(cwd)}
            </button>
            <button
              type="button"
              onClick={() => setCwdMenuOpen((o) => !o)}
              aria-expanded={cwdMenuOpen}
              aria-haspopup="menu"
              aria-label="Recent directories"
              title="Recent Directories"
              className="pl-1 pr-0.5 py-1 text-ink-muted hover:text-ink theme-interactive text-label shrink-0"
            >
              ▾
            </button>

            {cwdMenuOpen && (
              <div
                role="menu"
                aria-label="Recent working directories"
                className="absolute right-0 top-full mt-3 w-80 max-w-[calc(100vw-1rem)] bg-surface border border-rule-strong z-50"
              >
                <div className="px-4 py-2.5 border-b border-rule flex items-center justify-between">
                  <span className="theme-label text-ink-muted">RECENT WORKSPACES</span>
                  <button
                    type="button"
                    onClick={() => void handleBrowseFolder()}
                    className="theme-label text-ink hover:text-accent theme-interactive"
                  >
                    BROWSE
                  </button>
                </div>
                <div className="divide-y divide-rule">
                  {recentCwds.map((dir) => (
                    <button
                      key={dir}
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setCwdMenuOpen(false);
                        void switchCwd(dir);
                      }}
                      className={`w-full text-left px-4 py-2.5 font-mono text-caption truncate block theme-interactive ${
                        dir === cwd
                          ? "text-accent bg-surface-subtle"
                          : "text-ink hover:bg-surface-subtle"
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

          <span className="text-ink-muted text-label" aria-hidden="true">
            ·
          </span>

          {/* Model Switcher */}
          <div ref={modelMenuRef} className="relative flex items-center min-w-0">
            <button
              type="button"
              onClick={() => setModelMenuOpen((o) => !o)}
              aria-expanded={modelMenuOpen}
              aria-haspopup="menu"
              className="flex items-center gap-1 py-1 theme-label text-ink hover:text-accent theme-interactive min-w-0"
              title="Switch LLM Model (set_model)"
            >
              <span className="max-w-[110px] sm:max-w-[170px] truncate">
                {currentModel ? currentModel.name : "UNSET"}
              </span>
              <span className="text-ink-muted shrink-0" aria-hidden="true">
                ▾
              </span>
            </button>

            {modelMenuOpen && (
              <div
                role="menu"
                aria-label="Available models"
                className="absolute right-0 top-full mt-3 w-80 max-w-[calc(100vw-1rem)] bg-surface border border-rule-strong z-50 max-h-80 overflow-y-auto"
              >
                <div className="px-4 py-2.5 border-b border-rule theme-label text-ink-muted">
                  MODELS · {String(models.length).padStart(2, "0")}
                </div>
                {models.length === 0 ? (
                  <div className="px-4 py-3 font-mono text-caption text-ink-muted">
                    No models returned by get_available_models.
                  </div>
                ) : (
                  <div className="divide-y divide-rule">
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
                          className={`w-full text-left px-4 py-2.5 flex flex-col gap-0.5 theme-interactive ${
                            isActive ? "bg-surface-subtle" : "hover:bg-surface-subtle"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 min-w-0">
                              <span
                                aria-hidden="true"
                                className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                                  isActive ? "bg-accent" : "border border-ink bg-surface"
                                }`}
                              />
                              <span
                                className={`theme-label truncate ${
                                  isActive ? "text-accent" : "text-ink"
                                }`}
                              >
                                {m.name}
                              </span>
                            </span>
                            <span className="font-mono text-label text-ink-muted shrink-0">
                              {formatCompactNumber(m.contextWindow)}
                            </span>
                          </div>
                          <span className="font-mono text-label text-ink-muted truncate pl-3.5">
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

          <span className="text-ink-muted text-label" aria-hidden="true">
            ·
          </span>

          {/* Skills Selector */}
          <SkillsMenu />

          <span className="hidden lg:inline text-ink-muted text-label" aria-hidden="true">
            ·
          </span>

          {/* Issue Number + Compact Telemetry Tooltip */}
          <span
            data-tauri-drag-region
            className="hidden lg:inline theme-label text-ink-muted shrink-0"
            title={`Session Total: ${totalTokens.toLocaleString()} tokens | Context: ${contextTokens.toLocaleString()} / ${contextWindow.toLocaleString()} (${contextPercent}%)`}
          >
            NO. {issueNumber}
          </span>

          <span className="hidden sm:inline text-ink-muted text-label" aria-hidden="true">
            ·
          </span>

          {/* Transport Mode */}
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            {transportMode === "mock" && (
              <>
                <span className="theme-label text-ink-muted">MOCK</span>
                <span className="text-ink-muted text-label" aria-hidden="true">
                  ·
                </span>
              </>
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
              className={`theme-label theme-interactive ${
                !tauriAvailable && transportMode === "mock"
                  ? "text-ink-muted cursor-not-allowed"
                  : "text-ink hover:text-accent"
              }`}
            >
              {transportMode === "tauri" ? "MOCK" : tauriAvailable ? "RPC" : "WEB"}
            </button>
          </div>

          <span className="text-ink-muted text-label" aria-hidden="true">
            ·
          </span>

          {/* Quick Theme Switcher */}
          <button
            type="button"
            onClick={() => void setTheme(nextTheme)}
            aria-label={`Switch theme to ${THEME_LABELS[nextTheme]}`}
            title={`Switch to ${THEME_LABELS[nextTheme]} theme`}
            className="py-1 theme-label text-ink hover:text-accent theme-interactive shrink-0"
          >
            ⇄ {THEME_SHORT_LABELS[nextTheme]}
          </button>

          <span className="text-ink-muted text-label" aria-hidden="true">
            ·
          </span>

          {/* Settings Trigger */}
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open Pi executable settings"
            title="Settings (⌘,)"
            className="py-1 theme-label text-ink hover:text-accent theme-interactive shrink-0"
          >
            SETTINGS
          </button>
        </div>

        {/* 1px hairline animation along masthead bottom when running */}
        {isRunningState && (
          <div className="editorial-hairline-track absolute bottom-[-1px] left-0 right-0" aria-hidden="true">
            <div className="editorial-hairline-bar" />
          </div>
        )}
      </header>
    );
  }

  // =========================================================================
  // Bauhaus 1923 Header (Preserved via Semantic Tokens)
  // =========================================================================
  const dotColorClass = isErrorState
    ? "bg-status-error"
    : isRunningState
      ? "bg-status-running animate-bauhaus-blink"
      : connectionStatus === "connected"
        ? "bg-status-success"
        : "bg-ink";

  const barColorClass =
    contextPercent > 95
      ? "bg-status-error"
      : contextPercent > 80
        ? "bg-status-running"
        : "bg-status-success";

  return (
    <header
      data-tauri-drag-region
      className="h-12 shrink-0 bg-surface border-b-2 border-rule-strong flex items-stretch select-none z-30 min-w-0"
    >
      {/* Left traffic-light inset (macOS Tauri) + sidebar toggle + brand mark */}
      <div
        data-tauri-drag-region
        className={`${
          tauriAvailable ? "pl-[84px]" : "pl-3"
        } pr-3 border-r-2 border-rule-strong flex items-center gap-2 shrink-0`}
      >
        <LayoutToggleGroup variant="bauhaus" />

        <span
          className={`inline-block w-3 h-3 rounded-full border border-rule shrink-0 ${dotColorClass}`}
          title={`Status: ${statusText}`}
          aria-hidden="true"
        />

        <span data-tauri-drag-region className="theme-heading text-h3 text-ink">
          LUTHER
        </span>

        <span
          role="status"
          aria-live="polite"
          className={`px-1.5 py-0.5 theme-label border border-rule ${
            isErrorState
              ? "bg-status-error text-status-error-ink"
              : isRunningState
                ? "bg-status-running text-status-running-ink"
                : "bg-status-success text-status-success-ink"
          }`}
        >
          {statusText}
        </span>
      </div>

      {/* Working Directory Picker */}
      <div ref={cwdMenuRef} className="relative flex items-stretch border-r-2 border-rule-strong min-w-0">
        <button
          type="button"
          onClick={() => void handleBrowseFolder()}
          title={`Working directory: ${cwd} (Click to browse, ⌘O)`}
          className="px-2.5 sm:px-3 flex items-center gap-2 bg-surface text-ink hover:bg-ink hover:text-accent-ink theme-interactive min-w-0"
        >
          <span className="theme-label hidden md:inline shrink-0">CWD</span>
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
          className="px-2 border-l border-rule bg-surface text-ink theme-label hover:bg-ink hover:text-accent-ink theme-interactive shrink-0"
        >
          ▾
        </button>

        {cwdMenuOpen && (
          <div
            role="menu"
            aria-label="Recent working directories"
            className="absolute left-0 top-full mt-[-2px] w-80 max-w-[calc(100vw-1rem)] bg-surface-elevated border-2 border-rule-strong z-50"
          >
            <div className="px-3 py-1.5 bg-ink text-accent-ink theme-label flex items-center justify-between">
              <span>RECENT DIRECTORIES (MAX 5)</span>
              <button
                type="button"
                onClick={() => void handleBrowseFolder()}
                className="px-1.5 py-0.5 bg-accent text-accent-ink hover:bg-surface-elevated hover:text-ink theme-interactive"
              >
                BROWSE…
              </button>
            </div>
            <div className="divide-y divide-rule">
              {recentCwds.map((dir) => (
                <button
                  key={dir}
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    setCwdMenuOpen(false);
                    void switchCwd(dir);
                  }}
                  className={`w-full text-left px-3 py-2 font-mono text-caption truncate block theme-interactive ${
                    dir === cwd
                      ? "bg-accent text-accent-ink font-bold"
                      : "bg-surface-elevated text-ink hover:bg-ink hover:text-accent-ink"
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
      <div ref={modelMenuRef} className="relative flex items-stretch border-r-2 border-rule-strong min-w-0">
        <button
          type="button"
          onClick={() => setModelMenuOpen((o) => !o)}
          aria-expanded={modelMenuOpen}
          aria-haspopup="menu"
          className="px-2.5 sm:px-3 flex items-center gap-2 bg-surface text-ink hover:bg-ink hover:text-accent-ink theme-interactive min-w-0"
          title="Switch LLM Model (set_model)"
        >
          <span className="theme-label hidden md:inline shrink-0">MODEL</span>
          <span className="font-mono text-caption sm:text-mono max-w-[100px] sm:max-w-[180px] truncate">
            {currentModel ? currentModel.name : "UNSET"}
          </span>
          <span className="theme-label shrink-0" aria-hidden="true">
            ▾
          </span>
        </button>

        {modelMenuOpen && (
          <div
            role="menu"
            aria-label="Available models"
            className="absolute left-0 top-full mt-[-2px] w-80 max-w-[calc(100vw-1rem)] bg-surface-elevated border-2 border-rule-strong z-50 max-h-80 overflow-y-auto"
          >
            <div className="px-3 py-1.5 bg-ink text-accent-ink theme-label">
              AVAILABLE MODELS ({models.length})
            </div>
            {models.length === 0 ? (
              <div className="px-3 py-3 font-mono text-caption text-ink-soft">
                No models returned by get_available_models.
              </div>
            ) : (
              <div className="divide-y divide-rule">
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
                      className={`group w-full text-left px-3 py-2 flex flex-col gap-0.5 theme-interactive ${
                        isActive
                          ? "bg-accent text-accent-ink"
                          : "bg-surface-elevated text-ink hover:bg-ink hover:text-accent-ink"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="theme-label text-caption truncate">{m.name}</span>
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

      {/* Skills Selector */}
      <SkillsMenu />

      {/* Draggable Spacer */}
      <div data-tauri-drag-region className="flex-1 min-w-0" />

      {/* Token & Context Window Telemetry */}
      <div
        data-tauri-drag-region
        className="hidden lg:flex px-3 border-l-2 border-rule-strong items-center gap-3 shrink-0"
        title={`Session Total: ${totalTokens.toLocaleString()} tokens | Context: ${contextTokens.toLocaleString()} / ${contextWindow.toLocaleString()} (${contextPercent}%)`}
      >
        <div className="flex flex-col justify-center gap-1 min-w-[155px]">
          <div className="flex items-baseline justify-between gap-2">
            <span className="theme-label">CTX {contextPercent.toFixed(0)}%</span>
            <span className="font-mono text-label font-medium text-ink-soft">
              {formatCompactNumber(contextTokens)}/{formatCompactNumber(contextWindow)}
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Context window usage"
            aria-valuenow={Math.round(contextPercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="w-full h-2 border border-rule bg-surface-subtle overflow-hidden"
          >
            <div
              className={`h-full transition-[width] duration-theme ease-theme ${barColorClass}`}
              style={{ width: `${Math.min(100, Math.max(2, contextPercent))}%` }}
            />
          </div>
        </div>

        <div className="hidden xl:flex flex-col justify-center border-l border-rule pl-3">
          <span className="theme-label text-ink-muted">TOKENS</span>
          <span className="font-mono text-label">{formatCompactNumber(totalTokens)}</span>
        </div>
      </div>

      {/* Transport Mode Badge + Manual Switcher */}
      <div className="hidden sm:flex border-l-2 border-rule-strong items-stretch shrink-0">
        {transportMode === "mock" && (
          <div className="px-2.5 bg-status-running text-status-running-ink theme-label flex items-center border-r border-rule">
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
          className={`px-2.5 theme-label theme-interactive ${
            !tauriAvailable && transportMode === "mock"
              ? "bg-surface-subtle text-ink-muted cursor-not-allowed"
              : "bg-surface text-ink hover:bg-ink hover:text-accent-ink"
          }`}
        >
          {transportMode === "tauri" ? "→ MOCK" : tauriAvailable ? "→ RPC" : "WEB"}
        </button>
      </div>

      {/* Quick Theme Switcher */}
      <button
        type="button"
        onClick={() => void setTheme(nextTheme)}
        aria-label={`Switch theme to ${THEME_LABELS[nextTheme]}`}
        title={`Switch to ${THEME_LABELS[nextTheme]} theme`}
        className="px-2.5 border-l-2 border-rule-strong bg-surface text-ink theme-label hover:bg-ink hover:text-accent-ink theme-interactive shrink-0"
      >
        ⇄ {THEME_SHORT_LABELS[nextTheme]}
      </button>

      {/* Settings Button */}
      <button
        type="button"
        onClick={() => setSettingsOpen(true)}
        aria-label="Open Pi executable settings"
        title="Pi Executable Settings (⌘,)"
        className="px-3 border-l-2 border-rule-strong bg-surface text-ink theme-label hover:bg-ink hover:text-accent-ink theme-interactive shrink-0"
      >
        CFG
      </button>
    </header>
  );
}
