import { useLayoutStore } from "../../store/useLayoutStore";
import { usePiStore } from "../../store/usePiStore";
import { useTheme } from "../../styles/theme";
import { formatLastTwoSegments } from "../../utils/pathFormat";
import { Sidebar } from "../sidebar/Sidebar";

function ExplorerPlaceholder() {
  const { isVogue, isSynthwave } = useTheme();
  const cwd = usePiStore((s) => s.cwd);
  const setPrimarySidebarView = useLayoutStore((s) => s.setPrimarySidebarView);

  if (isSynthwave) {
    return (
      <aside
        aria-label="Workspace explorer"
        className="w-full h-full bg-surface-raised flex flex-col overflow-hidden"
      >
        <div className="px-5 pt-5 pb-4 border-b border-rule flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="theme-heading text-[11px] text-ink-muted">EXPLORER</span>
            <span className="font-mono text-label text-status-success">STAGE 2</span>
          </div>
          <div className="font-mono text-caption text-ink truncate" title={cwd}>
            {formatLastTwoSegments(cwd)}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 flex flex-col gap-4">
          <p className="text-caption text-ink-muted leading-relaxed m-0">
            Workspace file tree, git status badges, and read-only Shiki file preview tabs will
            appear here in Stage 2.
          </p>
          <button
            type="button"
            onClick={() => setPrimarySidebarView("sessions")}
            className="w-full py-2 px-3 rounded-control border border-rule-strong bg-surface text-ink theme-label hover:border-status-success hover:text-status-success theme-interactive"
          >
            VIEW SESSIONS
          </button>
        </div>
      </aside>
    );
  }

  if (isVogue) {
    return (
      <aside
        aria-label="Workspace explorer"
        className="w-full h-full bg-surface flex flex-col overflow-hidden"
      >
        <div className="px-6 pt-6 pb-5 border-b border-rule flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="theme-label text-ink-muted">EXPLORER</span>
            <span className="font-mono text-label text-ink-muted">STAGE 2</span>
          </div>
          <div className="font-display text-[20px] leading-snug text-ink truncate" title={cwd}>
            {formatLastTwoSegments(cwd)}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 flex flex-col gap-4">
          <p className="text-caption text-ink-muted leading-relaxed m-0">
            Workspace file tree, git status badges, and read-only Shiki file preview tabs will
            appear here in Stage 2.
          </p>
          <button
            type="button"
            onClick={() => setPrimarySidebarView("sessions")}
            className="w-full py-2 px-3 border border-rule-strong bg-surface text-ink theme-label hover:bg-ink hover:text-accent-ink hover:border-ink theme-interactive"
          >
            VIEW SESSIONS
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Workspace explorer"
      className="w-full h-full bg-surface-subtle flex flex-col overflow-hidden"
    >
      <div className="px-4 py-3 border-b-2 border-rule-strong bg-surface flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <span className="theme-label text-ink-soft">EXPLORER</span>
          <span className="theme-label px-1 border border-rule bg-surface-elevated text-ink">
            STAGE 2
          </span>
        </div>
        <div className="font-mono text-caption font-bold text-ink truncate" title={cwd}>
          {formatLastTwoSegments(cwd)}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
        <p className="text-caption text-ink-soft leading-snug m-0">
          Workspace file tree, git status badges, and read-only Shiki file preview tabs will appear
          here in Stage 2.
        </p>
        <button
          type="button"
          onClick={() => setPrimarySidebarView("sessions")}
          className="w-full py-2 px-3 border-2 border-rule-strong bg-surface-elevated text-ink theme-label hover:bg-ink hover:text-accent-ink theme-interactive"
        >
          VIEW SESSIONS
        </button>
      </div>
    </aside>
  );
}

export function PrimarySidebar() {
  const primarySidebarView = useLayoutStore((s) => s.primarySidebarView);

  return (
    <div className="w-full h-full flex flex-col overflow-hidden">
      {primarySidebarView === "explorer" ? <ExplorerPlaceholder /> : <Sidebar embedded />}
    </div>
  );
}
