import { useLayoutStore, type BottomPanelTab } from "../../store/useLayoutStore";
import { usePiStore } from "../../store/usePiStore";
import { useTerminalStore } from "../../store/useTerminalStore";
import { useTheme } from "../../styles/theme";
import { StderrLogDrawer } from "../common/StderrLogDrawer";
import { TerminalPanel } from "../terminal/TerminalPanel";

export function BottomPanel() {
  const { isVogue, isSynthwave } = useTheme();
  const bottomPanelTab = useLayoutStore((s) => s.bottomPanelTab);
  const setBottomPanelTab = useLayoutStore((s) => s.setBottomPanelTab);
  const setBottomPanelOpen = useLayoutStore((s) => s.setBottomPanelOpen);
  const stderrCount = usePiStore((s) => s.stderrLogs.length);
  const terminalCount = useTerminalStore((s) => s.tabs.length);
  const requestTerminalFocus = useTerminalStore((s) => s.requestFocus);

  const tabs: Array<{ id: BottomPanelTab; label: string; shortcut: string; badge?: string }> = [
    {
      id: "terminal",
      label: "TERMINAL",
      shortcut: "Ctrl+`",
      badge: terminalCount > 0 ? `(${String(terminalCount).padStart(2, "0")})` : undefined,
    },
    {
      id: "log",
      label: "LOG",
      shortcut: "⌘L",
      badge: `STDERR (${String(stderrCount).padStart(2, "0")})`,
    },
  ];

  const headerClass = isSynthwave
    ? "h-9 px-4 border-b border-rule bg-surface-raised"
    : isVogue
      ? "h-9 px-5 border-b border-rule bg-surface"
      : "h-8 px-3 border-b-2 border-rule-strong bg-surface";

  const handleSelectTab = (tabId: BottomPanelTab) => {
    setBottomPanelTab(tabId);
    if (tabId === "terminal") {
      requestTerminalFocus();
    }
  };

  return (
    <section
      aria-label="Bottom panel"
      className="w-full h-full flex flex-col overflow-hidden bg-surface"
    >
      {/* Tab bar */}
      <div className={`shrink-0 flex items-center justify-between gap-2 select-none ${headerClass}`}>
        <div role="tablist" aria-label="Bottom panel tabs" className="flex items-stretch h-full gap-1">
          {tabs.map((tab) => {
            const active = bottomPanelTab === tab.id;
            const tabClass = isSynthwave
              ? active
                ? "text-status-success border-b-2 border-status-success"
                : "text-ink-muted hover:text-ink border-b-2 border-transparent"
              : isVogue
                ? active
                  ? "text-ink border-b border-accent"
                  : "text-ink-muted hover:text-ink border-b border-transparent"
                : active
                  ? "bg-ink text-accent-ink px-2.5"
                  : "text-ink hover:bg-surface-subtle px-2.5";

            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                title={`${tab.label} (${tab.shortcut})`}
                onClick={() => handleSelectTab(tab.id)}
                className={`flex items-center gap-2 px-2 theme-label theme-interactive ${tabClass}`}
              >
                <span>{tab.label}</span>
                {tab.badge && (
                  <span
                    className={`font-mono text-label tracking-normal ${
                      !isVogue && !isSynthwave && active ? "text-accent-ink" : "text-ink-muted"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setBottomPanelOpen(false)}
          aria-label="Close bottom panel"
          title="Close Bottom Panel (⌘J)"
          className={`px-2 py-0.5 theme-label theme-interactive ${
            isSynthwave
              ? "text-ink-muted hover:text-accent"
              : isVogue
                ? "text-ink-muted hover:text-accent"
                : "border border-rule bg-surface-elevated text-ink hover:bg-ink hover:text-accent-ink"
          }`}
        >
          CLOSE ×
        </button>
      </div>

      {/* Active tab body (keep Terminal mounted across tab switches to avoid flicker) */}
      <div className="flex-1 min-h-0 overflow-hidden relative">
        <div className={bottomPanelTab === "terminal" ? "h-full w-full" : "hidden"}>
          <TerminalPanel active={bottomPanelTab === "terminal"} />
        </div>
        {bottomPanelTab === "log" && <StderrLogDrawer embedded />}
      </div>
    </section>
  );
}
