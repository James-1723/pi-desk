import { useLayoutStore, type PrimarySidebarView } from "../../store/useLayoutStore";
import { usePiStore } from "../../store/usePiStore";
import { useTheme } from "../../styles/theme";

interface ActivityItem {
  id: PrimarySidebarView;
  label: string;
  shortcut: string;
}

const ACTIVITY_ITEMS: readonly ActivityItem[] = [
  { id: "sessions", label: "Sessions & Branch Tree", shortcut: "⌘B" },
  { id: "explorer", label: "Explorer", shortcut: "⌘⇧E" },
] as const;

function SessionsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <circle cx="5" cy="4.5" r="1.75" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="5" cy="13.5" r="1.75" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="13" cy="9" r="1.75" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M5 6.25V11.75M5 9H11.25"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="square"
      />
    </svg>
  );
}

function ExplorerIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path
        d="M2.5 4.25H7.25L8.75 6H15.5V13.75H2.5V4.25Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <circle cx="9" cy="9" r="2.4" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M9 2.25V4.1M9 13.9V15.75M2.25 9H4.1M13.9 9H15.75M4.23 4.23L5.54 5.54M12.46 12.46L13.77 13.77M13.77 4.23L12.46 5.54M5.54 12.46L4.23 13.77"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="square"
      />
    </svg>
  );
}

export function ActivityBar() {
  const { isVogue, isSynthwave } = useTheme();
  const primarySidebarOpen = useLayoutStore((s) => s.primarySidebarOpen);
  const primarySidebarView = useLayoutStore((s) => s.primarySidebarView);
  const selectPrimarySidebarView = useLayoutStore((s) => s.selectPrimarySidebarView);
  const settingsOpen = usePiStore((s) => s.settingsOpen);
  const setSettingsOpen = usePiStore((s) => s.setSettingsOpen);

  const railBorderClass = isSynthwave
    ? "bg-surface border-r border-rule-strong"
    : isVogue
      ? "bg-surface border-r border-rule"
      : "bg-surface border-r-2 border-rule-strong";

  return (
    <nav
      aria-label="Workspace activity bar"
      className={`w-11 shrink-0 h-full flex flex-col items-center justify-between py-2 select-none ${railBorderClass}`}
    >
      {/* Top view switchers */}
      <div className="flex flex-col items-center gap-1 w-full">
        {ACTIVITY_ITEMS.map((item) => {
          const isActive = primarySidebarOpen && primarySidebarView === item.id;
          const buttonClass = isSynthwave
            ? isActive
              ? "text-status-success bg-surface-raised"
              : "text-ink-muted hover:text-ink hover:bg-surface-subtle"
            : isVogue
              ? isActive
                ? "text-ink bg-surface-subtle"
                : "text-ink-muted hover:text-ink hover:bg-surface-subtle"
              : isActive
                ? "bg-ink text-accent-ink"
                : "text-ink-soft hover:bg-surface-subtle hover:text-ink";

          const indicatorClass = isSynthwave
            ? "bg-status-success"
            : isVogue
              ? "bg-accent"
              : "bg-accent";

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectPrimarySidebarView(item.id)}
              aria-label={item.label}
              aria-pressed={isActive}
              title={`${item.label} (${item.shortcut})`}
              className={`relative w-full h-10 flex items-center justify-center theme-interactive ${buttonClass}`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className={`absolute left-0 top-1.5 bottom-1.5 w-[2px] ${indicatorClass}`}
                />
              )}
              {item.id === "sessions" ? <SessionsIcon /> : <ExplorerIcon />}
            </button>
          );
        })}
      </div>

      {/* Bottom settings trigger */}
      <div className="flex flex-col items-center gap-1 w-full">
        <button
          type="button"
          onClick={() => setSettingsOpen(!settingsOpen)}
          aria-label="Settings"
          aria-pressed={settingsOpen}
          title="Settings (⌘,)"
          className={`relative w-full h-10 flex items-center justify-center theme-interactive ${
            isSynthwave
              ? settingsOpen
                ? "text-status-success bg-surface-raised"
                : "text-ink-muted hover:text-ink hover:bg-surface-subtle"
              : isVogue
                ? settingsOpen
                  ? "text-accent bg-surface-subtle"
                  : "text-ink-muted hover:text-ink hover:bg-surface-subtle"
                : settingsOpen
                  ? "bg-ink text-accent-ink"
                  : "text-ink-soft hover:bg-surface-subtle hover:text-ink"
          }`}
        >
          <SettingsIcon />
        </button>
      </div>
    </nav>
  );
}
