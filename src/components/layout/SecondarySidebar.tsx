import { useLayoutStore } from "../../store/useLayoutStore";
import { useTheme } from "../../styles/theme";

const WORKFLOW_STAGES = [
  { step: "01", title: "Plan with Claude", detail: "Generate structured PLAN.md task checklist" },
  { step: "02", title: "Approve & Execute", detail: "Dispatch individual steps to Pi Coding Agent" },
  { step: "03", title: "Verify & Review", detail: "Run checks and automated code review gates" },
] as const;

export function SecondarySidebar() {
  const { isVogue, isSynthwave } = useTheme();
  const setSecondarySidebarOpen = useLayoutStore((s) => s.setSecondarySidebarOpen);

  if (isSynthwave) {
    return (
      <aside
        aria-label="Plan and review sidebar"
        className="w-full h-full bg-surface-raised flex flex-col overflow-hidden"
      >
        <div className="px-5 pt-5 pb-4 border-b border-rule flex items-baseline justify-between gap-3 bg-surface">
          <div>
            <div className="theme-label text-status-success mb-1">WORKFLOW // STAGE 5</div>
            <h2 className="theme-heading text-[16px] leading-none text-ink m-0">PLAN & REVIEW</h2>
          </div>
          <button
            type="button"
            onClick={() => setSecondarySidebarOpen(false)}
            aria-label="Close Plan sidebar"
            title="Close Secondary Sidebar (⌘⌥B)"
            className="theme-label text-ink-muted hover:text-accent theme-interactive py-0.5"
          >
            CLOSE ×
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 flex flex-col gap-4">
          <p className="text-caption text-ink-muted leading-relaxed m-0">
            The Claude planning and review inspector will dock here in Stage 5.
          </p>

          <div className="flex flex-col divide-y divide-rule border-t border-b border-rule">
            {WORKFLOW_STAGES.map((item) => (
              <div key={item.step} className="py-3 flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-label text-status-success">{item.step}</span>
                  <span className="theme-heading text-[12px] text-ink">{item.title}</span>
                </div>
                <span className="text-caption text-ink-muted pl-6">{item.detail}</span>
              </div>
            ))}
          </div>
        </div>
      </aside>
    );
  }

  if (isVogue) {
    return (
      <aside
        aria-label="Plan and review sidebar"
        className="w-full h-full bg-surface flex flex-col overflow-hidden"
      >
        <div className="px-6 pt-6 pb-5 border-b border-rule flex items-baseline justify-between gap-3">
          <div>
            <div className="theme-label text-ink-muted mb-1">WORKFLOW · STAGE 5</div>
            <h2 className="font-display text-[22px] leading-none text-ink m-0">Plan & Review</h2>
          </div>
          <button
            type="button"
            onClick={() => setSecondarySidebarOpen(false)}
            aria-label="Close Plan sidebar"
            title="Close Secondary Sidebar (⌘⌥B)"
            className="theme-label text-ink-muted hover:text-accent theme-interactive py-0.5"
          >
            CLOSE ×
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 flex flex-col gap-5">
          <p className="text-caption text-ink-muted leading-relaxed m-0">
            The Claude planning and review inspector will dock here in Stage 5.
          </p>

          <div className="flex flex-col divide-y divide-rule border-t border-b border-rule">
            {WORKFLOW_STAGES.map((item) => (
              <div key={item.step} className="py-3.5 flex flex-col gap-1">
                <div className="flex items-baseline gap-2.5">
                  <span className="font-mono text-label text-ink-muted">{item.step}</span>
                  <span className="font-display text-[16px] text-ink">{item.title}</span>
                </div>
                <span className="text-caption text-ink-muted pl-6">{item.detail}</span>
              </div>
            ))}
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Plan and review sidebar"
      className="w-full h-full bg-surface-subtle flex flex-col overflow-hidden"
    >
      <div className="px-4 py-3 border-b-2 border-rule-strong bg-surface flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="theme-label text-ink truncate">PLAN & REVIEW</span>
          <span className="theme-label px-1 border border-rule bg-surface-elevated text-ink shrink-0">
            STAGE 5
          </span>
        </div>
        <button
          type="button"
          onClick={() => setSecondarySidebarOpen(false)}
          aria-label="Close Plan sidebar"
          title="Close Secondary Sidebar (⌘⌥B)"
          className="px-1.5 py-0.5 border border-rule bg-surface-elevated text-ink theme-label hover:bg-ink hover:text-accent-ink theme-interactive shrink-0"
        >
          ×
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
        <p className="text-caption text-ink-soft leading-snug m-0">
          The Claude planning and review inspector will dock here in Stage 5.
        </p>

        <div className="flex flex-col gap-2">
          {WORKFLOW_STAGES.map((item) => (
            <div
              key={item.step}
              className="border-2 border-rule-strong bg-surface-elevated p-3 flex flex-col gap-1"
            >
              <div className="flex items-center gap-2">
                <span className="px-1 bg-ink text-accent-ink font-mono text-label">
                  {item.step}
                </span>
                <span className="theme-label text-ink">{item.title}</span>
              </div>
              <span className="text-caption text-ink-soft leading-snug">{item.detail}</span>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}
