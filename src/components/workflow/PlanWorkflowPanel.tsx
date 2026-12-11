import { useEffect, useState } from "react";
import { isTauriRuntime } from "../../pi/transport";
import { useExplorerStore } from "../../store/useExplorerStore";
import { useLayoutStore } from "../../store/useLayoutStore";
import { usePiStore } from "../../store/usePiStore";
import { useWorkflowStore } from "../../store/useWorkflowStore";
import { useTheme } from "../../styles/theme";
import type { PlanStep, PlanStepStatus, WorkflowPhase } from "../../workflow/types";

const WORKFLOW_GUIDE = [
  { step: "01", title: "Plan with Claude", detail: "Generate structured PLAN.md task checklist" },
  { step: "02", title: "Approve PLAN.md", detail: "Inspect or edit Markdown, then unlock execution" },
  { step: "03", title: "Run Step & Review", detail: "Dispatch one step to Pi, then verify with Claude" },
] as const;

function phaseBadgeText(phase: WorkflowPhase): string {
  switch (phase) {
    case "planning":
      return "PLANNING";
    case "draft":
      return "DRAFT";
    case "approved":
      return "APPROVED";
    case "executing":
      return "RUNNING";
    case "reviewing":
      return "REVIEWING";
    case "completed":
      return "DONE";
    case "error":
      return "ERROR";
    case "idle":
    default:
      return "IDLE";
  }
}

function stepStatusLabel(status: PlanStepStatus): string {
  switch (status) {
    case "in_progress":
      return "RUNNING";
    case "awaiting_review":
      return "REVIEW";
    case "passed":
      return "PASS";
    case "failed":
      return "FAIL";
    case "skipped":
      return "SKIP";
    case "pending":
    default:
      return "PENDING";
  }
}

function stepCheckboxGlyph(status: PlanStepStatus): string {
  switch (status) {
    case "passed":
      return "[x]";
    case "in_progress":
    case "awaiting_review":
      return "[-]";
    case "failed":
      return "[!]";
    case "skipped":
      return "[~]";
    case "pending":
    default:
      return "[ ]";
  }
}

export function PlanWorkflowPanel() {
  const { isVogue, isSynthwave } = useTheme();
  const setSecondarySidebarOpen = useLayoutStore((s) => s.setSecondarySidebarOpen);
  const piStreaming = usePiStore((s) => s.isStreaming);
  const cwd = usePiStore((s) => s.cwd);
  const setSettingsOpen = usePiStore((s) => s.setSettingsOpen);
  const openExplorerFile = useExplorerStore((s) => s.openFile);

  const phase = useWorkflowStore((s) => s.phase);
  const goalInput = useWorkflowStore((s) => s.goalInput);
  const plan = useWorkflowStore((s) => s.plan);
  const planMarkdown = useWorkflowStore((s) => s.planMarkdown);
  const existingPlanDetected = useWorkflowStore((s) => s.existingPlanDetected);
  const activeStepId = useWorkflowStore((s) => s.activeStepId);
  const claudePathInfo = useWorkflowStore((s) => s.claudePathInfo);
  const error = useWorkflowStore((s) => s.error);
  const statusNote = useWorkflowStore((s) => s.statusNote);
  const mockReviewOutcome = useWorkflowStore((s) => s.mockReviewOutcome);

  const refreshClaudePath = useWorkflowStore((s) => s.refreshClaudePath);
  const setGoalInput = useWorkflowStore((s) => s.setGoalInput);
  const setMockReviewOutcome = useWorkflowStore((s) => s.setMockReviewOutcome);
  const clearError = useWorkflowStore((s) => s.clearError);
  const generatePlan = useWorkflowStore((s) => s.generatePlan);
  const loadPlanFromDisk = useWorkflowStore((s) => s.loadPlanFromDisk);
  const applyEditedMarkdown = useWorkflowStore((s) => s.applyEditedMarkdown);
  const openPlanInPreview = useWorkflowStore((s) => s.openPlanInPreview);
  const approvePlan = useWorkflowStore((s) => s.approvePlan);
  const unapprovePlan = useWorkflowStore((s) => s.unapprovePlan);
  const runStep = useWorkflowStore((s) => s.runStep);
  const reviewStep = useWorkflowStore((s) => s.reviewStep);
  const cancelActiveOperation = useWorkflowStore((s) => s.cancelActiveOperation);
  const clearPlan = useWorkflowStore((s) => s.clearPlan);

  const [viewMode, setViewMode] = useState<"steps" | "markdown">("steps");
  const [draftMarkdown, setDraftMarkdown] = useState(planMarkdown);
  const [markdownError, setMarkdownError] = useState<string | null>(null);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [showReplanComposer, setShowReplanComposer] = useState(false);

  const isBusy = phase === "planning" || phase === "executing" || phase === "reviewing";
  const inTauri = isTauriRuntime();

  useEffect(() => {
    setDraftMarkdown(planMarkdown);
    setMarkdownError(null);
  }, [planMarkdown]);

  useEffect(() => {
    if (!plan) {
      setViewMode("steps");
      setShowReplanComposer(false);
    }
  }, [plan]);

  const toggleStepExpanded = (stepId: string) => {
    setExpandedSteps((prev) => ({
      ...prev,
      [stepId]: prev[stepId] === undefined ? false : !prev[stepId],
    }));
  };

  const isStepExpanded = (step: PlanStep, index: number): boolean => {
    if (expandedSteps[step.id] !== undefined) return expandedSteps[step.id];
    return index === 0 || step.status === "in_progress" || step.status === "failed" || Boolean(step.review);
  };

  const handleSaveMarkdown = async () => {
    const err = await applyEditedMarkdown(draftMarkdown);
    setMarkdownError(err);
    if (!err) {
      setViewMode("steps");
    }
  };

  const handleOpenRelativeFile = (relPath: string) => {
    const cleanRel = relPath.replace(/^\/+/, "");
    const cleanRoot = cwd.replace(/\/+$/, "");
    const fullPath = `${cleanRoot}/${cleanRel}`;
    const name = cleanRel.split("/").pop() || cleanRel;
    void openExplorerFile({
      name,
      path: fullPath,
      relativePath: cleanRel,
    });
  };

  const passedCount = plan ? plan.steps.filter((s) => s.status === "passed").length : 0;
  const totalCount = plan ? plan.steps.length : 0;

  // Theme-derived structural styling using strictly semantic tokens
  const asideBg = isSynthwave
    ? "bg-surface-raised"
    : isVogue
      ? "bg-surface"
      : "bg-surface-subtle";

  const headerClass = isSynthwave
    ? "px-4 pt-4 pb-3 border-b border-rule-strong bg-surface flex items-start justify-between gap-2"
    : isVogue
      ? "px-5 pt-5 pb-4 border-b border-rule bg-surface flex items-start justify-between gap-2"
      : "px-3.5 py-2.5 border-b-2 border-rule-strong bg-surface flex items-center justify-between gap-2";

  const cardClass = isSynthwave
    ? "rounded-control border border-rule-strong bg-surface p-3"
    : isVogue
      ? "border border-rule bg-surface p-3.5"
      : "border-2 border-rule-strong bg-surface-elevated p-3";

  const subtleCardClass = isSynthwave
    ? "rounded-control border border-rule bg-surface-subtle p-2.5"
    : isVogue
      ? "border border-rule bg-surface-subtle p-3"
      : "border border-rule bg-surface p-2.5";

  const primaryBtnClass = isSynthwave
    ? "px-3 py-1.5 rounded-control border border-accent bg-surface text-ink theme-label enabled:hover:bg-accent enabled:hover:text-accent-ink enabled:theme-glow disabled:border-rule disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed theme-interactive"
    : isVogue
      ? "px-3 py-1.5 border border-ink bg-ink text-accent-ink theme-label enabled:hover:bg-accent enabled:hover:border-accent disabled:border-rule disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed theme-interactive"
      : "px-3 py-1.5 border-2 border-rule-strong bg-accent text-accent-ink theme-label enabled:hover:bg-ink enabled:hover:text-accent-ink disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed theme-interactive";

  const secondaryBtnClass = isSynthwave
    ? "px-2.5 py-1 rounded-control border border-rule-strong bg-surface text-ink theme-label enabled:hover:border-status-success enabled:hover:text-status-success disabled:border-rule disabled:text-ink-muted disabled:cursor-not-allowed theme-interactive"
    : isVogue
      ? "px-2.5 py-1 border border-rule-strong bg-surface text-ink theme-label enabled:hover:border-ink enabled:hover:bg-ink enabled:hover:text-accent-ink disabled:border-rule disabled:text-ink-muted disabled:cursor-not-allowed theme-interactive"
      : "px-2.5 py-1 border border-rule bg-surface-elevated text-ink theme-label enabled:hover:bg-ink enabled:hover:text-accent-ink disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed theme-interactive";

  const dangerBtnClass = isSynthwave
    ? "px-2.5 py-1 rounded-control border border-status-error bg-surface text-status-error theme-label hover:bg-status-error hover:text-status-error-ink theme-glow theme-interactive"
    : isVogue
      ? "px-2.5 py-1 border border-status-error bg-surface text-status-error theme-label hover:bg-status-error hover:text-status-error-ink theme-interactive"
      : "px-2.5 py-1 border border-rule bg-status-error text-status-error-ink theme-label hover:bg-ink hover:text-accent-ink theme-interactive";

  const inputBoxClass = isSynthwave
    ? "w-full rounded-control border border-rule-strong bg-surface text-ink placeholder:text-ink-muted p-2.5 text-caption font-ui leading-relaxed focus-within:border-status-success theme-focus-glow focus-visible:outline-none resize-y"
    : isVogue
      ? "w-full border border-rule-strong bg-surface text-ink placeholder:text-ink-muted p-2.5 text-caption font-ui leading-relaxed focus:border-ink focus-visible:outline-none resize-y"
      : "w-full border-2 border-rule-strong bg-surface-elevated text-ink placeholder:text-ink-muted p-2.5 text-caption font-ui leading-snug focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent resize-y";

  const statusPillClass = (status: PlanStepStatus): string => {
    if (status === "passed") {
      return isSynthwave
        ? "border-status-success text-status-success bg-surface-subtle"
        : "border-rule bg-status-success text-status-success-ink";
    }
    if (status === "failed") {
      return isSynthwave
        ? "border-status-error text-status-error bg-surface-subtle"
        : "border-rule bg-status-error text-status-error-ink";
    }
    if (status === "in_progress" || status === "awaiting_review") {
      return isSynthwave
        ? "border-status-running text-status-running bg-surface-subtle"
        : "border-rule bg-status-running text-status-running-ink";
    }
    return "border-rule bg-surface-subtle text-ink-muted";
  };

  const phasePillClass = (): string => {
    if (phase === "completed") {
      return isSynthwave
        ? "border-status-success text-status-success bg-surface-raised"
        : "border-rule bg-status-success text-status-success-ink";
    }
    if (phase === "planning" || phase === "executing" || phase === "reviewing") {
      return isSynthwave
        ? "border-status-running text-status-running bg-surface-raised theme-glow-running"
        : "border-rule bg-status-running text-status-running-ink";
    }
    if (phase === "error") {
      return "border-status-error bg-status-error text-status-error-ink";
    }
    if (phase === "approved") {
      return isSynthwave
        ? "border-status-success text-status-success bg-surface-raised"
        : "border-ink bg-ink text-accent-ink";
    }
    return "border-rule bg-surface-subtle text-ink-muted";
  };

  return (
    <aside
      aria-label="Plan and review sidebar"
      className={`w-full h-full ${asideBg} flex flex-col overflow-hidden`}
    >
      {/* Header */}
      <div className={headerClass}>
        <div className="min-w-0">
          {isSynthwave ? (
            <>
              <div className="theme-label text-status-success mb-1">WORKFLOW // CLAUDE</div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="theme-heading text-[15px] leading-none text-ink m-0">
                  PLAN & REVIEW
                </h2>
                <span className={`theme-label px-1.5 py-0.5 rounded-control border ${phasePillClass()}`}>
                  {phaseBadgeText(phase)}
                </span>
              </div>
            </>
          ) : isVogue ? (
            <>
              <div className="theme-label text-ink-muted mb-1">WORKFLOW · CLAUDE</div>
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <h2 className="font-display text-[21px] leading-none text-ink m-0">
                  Plan & Review
                </h2>
                <span className={`theme-label px-1.5 py-0.5 border ${phasePillClass()}`}>
                  {phaseBadgeText(phase)}
                </span>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              <span className="theme-label text-ink truncate">PLAN & REVIEW</span>
              <span className={`theme-label px-1.5 py-0.5 border shrink-0 ${phasePillClass()}`}>
                {phaseBadgeText(phase)}
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setSecondarySidebarOpen(false)}
          aria-label="Close Plan sidebar"
          title="Close Secondary Sidebar (⌘⌥B)"
          className={
            isVogue || isSynthwave
              ? "theme-label text-ink-muted hover:text-accent theme-interactive py-0.5 shrink-0"
              : "px-1.5 py-0.5 border border-rule bg-surface-elevated text-ink theme-label hover:bg-ink hover:text-accent-ink theme-interactive shrink-0"
          }
        >
          {isVogue || isSynthwave ? "CLOSE ×" : "×"}
        </button>
      </div>

      {/* Active progress hairline */}
      {isBusy && (
        <div className="shrink-0">
          <div className="editorial-hairline-track">
            <div className="editorial-hairline-bar" />
          </div>
          <div className="px-4 py-2 border-b border-rule bg-surface-subtle flex items-center justify-between gap-2">
            <span className="text-caption text-ink truncate" title={statusNote ?? undefined}>
              {statusNote || "Working…"}
            </span>
            <button
              type="button"
              onClick={() => void cancelActiveOperation()}
              className={`${dangerBtnClass} shrink-0`}
            >
              CANCEL
            </button>
          </div>
        </div>
      )}

      {/* Non-busy status note */}
      {!isBusy && statusNote && (
        <div className="px-4 py-2 border-b border-rule bg-surface-subtle text-caption text-ink-soft leading-snug">
          {statusNote}
        </div>
      )}

      {/* Error banner */}
      {error && (
        <div
          role="alert"
          className="px-4 py-2.5 border-b border-status-error bg-surface-subtle flex items-start justify-between gap-2"
        >
          <span className="text-caption text-status-error leading-snug break-words">{error}</span>
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss workflow error"
            className="theme-label text-status-error hover:text-ink shrink-0"
          >
            ×
          </button>
        </div>
      )}

      {/* Mock Mode Reviewer Toggle (Browser preview only) */}
      {!inTauri && (
        <div className="px-4 py-1.5 border-b border-rule bg-surface flex items-center justify-between gap-2">
          <span className="theme-label text-ink-muted">MOCK REVIEW</span>
          <div className="flex items-center gap-1" role="group" aria-label="Mock Claude review outcome">
            <button
              type="button"
              aria-pressed={mockReviewOutcome === "pass"}
              onClick={() => setMockReviewOutcome("pass")}
              className={`px-2 py-0.5 rounded-control border theme-label theme-interactive ${
                mockReviewOutcome === "pass"
                  ? isSynthwave
                    ? "border-status-success text-status-success bg-surface-raised"
                    : "border-ink bg-ink text-accent-ink"
                  : "border-rule bg-surface text-ink-muted hover:text-ink"
              }`}
            >
              PASS
            </button>
            <button
              type="button"
              aria-pressed={mockReviewOutcome === "fail"}
              onClick={() => setMockReviewOutcome("fail")}
              className={`px-2 py-0.5 rounded-control border theme-label theme-interactive ${
                mockReviewOutcome === "fail"
                  ? "border-status-error bg-status-error text-status-error-ink"
                  : "border-rule bg-surface text-ink-muted hover:text-ink"
              }`}
            >
              FAIL
            </button>
          </div>
        </div>
      )}

      {/* Main scrollable body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 flex flex-col gap-4">
        {/* Tauri Claude CLI availability warning */}
        {inTauri && claudePathInfo && !claudePathInfo.path && (
          <div className={`${subtleCardClass} flex flex-col gap-2`}>
            <div className="theme-label text-status-error">CLAUDE CLI NOT FOUND</div>
            <p className="text-caption text-ink-soft m-0 leading-snug">
              Configure a custom <span className="font-mono text-ink">claude</span> binary path in
              Settings (<span className="font-mono">⌘,</span>) or install Claude Code CLI in your
              login <span className="font-mono">$PATH</span>.
            </p>
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className={secondaryBtnClass}
              >
                OPEN SETTINGS
              </button>
              <button
                type="button"
                onClick={() => void refreshClaudePath()}
                className={secondaryBtnClass}
              >
                RESCAN
              </button>
            </div>
          </div>
        )}

        {/* Composer (Idle or Re-plan) */}
        {(!plan || showReplanComposer) && (
          <div className={`${cardClass} flex flex-col gap-2.5`}>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="workflow-goal-input" className="theme-label text-ink-muted">
                {plan ? "RE-PLAN GOAL WITH CLAUDE" : "GOAL FOR CLAUDE PLANNER"}
              </label>
              {plan && (
                <button
                  type="button"
                  onClick={() => setShowReplanComposer(false)}
                  className="theme-label text-ink-muted hover:text-ink"
                >
                  CANCEL
                </button>
              )}
            </div>

            <textarea
              id="workflow-goal-input"
              rows={3}
              value={goalInput}
              disabled={isBusy}
              onChange={(e) => setGoalInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.metaKey && e.key === "Enter" && !isBusy && goalInput.trim()) {
                  e.preventDefault();
                  setShowReplanComposer(false);
                  void generatePlan();
                }
              }}
              placeholder="Describe the feature or refactor for Claude to break into PLAN.md steps… (⌘↩)"
              className={inputBoxClass}
            />

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={isBusy || !goalInput.trim()}
                onClick={() => {
                  setShowReplanComposer(false);
                  void generatePlan();
                }}
                className={`${primaryBtnClass} flex-1`}
              >
                {phase === "planning" ? "PLANNING…" : "PLAN WITH CLAUDE"}
              </button>

              {!plan && existingPlanDetected && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void loadPlanFromDisk()}
                  className={secondaryBtnClass}
                  title="Load existing PLAN.md from current workspace"
                >
                  LOAD PLAN.MD
                </button>
              )}
            </div>
          </div>
        )}

        {/* Empty state workflow guide */}
        {!plan && (
          <div className="flex flex-col divide-y divide-rule border-t border-b border-rule">
            {WORKFLOW_GUIDE.map((item) => (
              <div key={item.step} className="py-3 flex flex-col gap-1">
                <div className="flex items-baseline gap-2">
                  <span
                    className={`font-mono text-label ${
                      isSynthwave ? "text-status-success" : "text-ink-muted"
                    }`}
                  >
                    {item.step}
                  </span>
                  <span
                    className={
                      isVogue
                        ? "font-display text-[15px] text-ink"
                        : isSynthwave
                          ? "theme-heading text-[12px] text-ink"
                          : "theme-label text-ink"
                    }
                  >
                    {item.title}
                  </span>
                </div>
                <span className="text-caption text-ink-muted pl-6 leading-snug">{item.detail}</span>
              </div>
            ))}
          </div>
        )}

        {/* Active Plan Workspace */}
        {plan && (
          <>
            {/* Plan Header & Controls */}
            <div className={`${cardClass} flex flex-col gap-3`}>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="theme-label text-ink-muted">
                    PLAN.MD · {passedCount}/{totalCount} PASS
                  </span>
                  <span className="font-mono text-label text-ink-muted">{plan.planner}</span>
                </div>
                <h3
                  className={
                    isVogue
                      ? "font-display text-[18px] leading-snug text-ink m-0"
                      : isSynthwave
                        ? "theme-heading text-[13px] leading-snug text-ink m-0"
                        : "font-display font-bold text-[14px] uppercase leading-snug text-ink m-0"
                  }
                >
                  {plan.title}
                </h3>
                {plan.goal && (
                  <p className="text-caption text-ink-soft m-0 leading-relaxed whitespace-pre-wrap">
                    {plan.goal}
                  </p>
                )}
              </div>

              {/* View Mode Switcher + Preview */}
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-rule flex-wrap">
                <div className="flex items-center gap-1" role="tablist" aria-label="Plan view mode">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === "steps"}
                    onClick={() => setViewMode("steps")}
                    className={`px-2 py-1 rounded-control border theme-label theme-interactive ${
                      viewMode === "steps"
                        ? isSynthwave
                          ? "border-status-success text-status-success bg-surface-raised"
                          : "border-ink bg-ink text-accent-ink"
                        : "border-rule bg-surface text-ink-muted hover:text-ink"
                    }`}
                  >
                    STEPS ({plan.steps.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === "markdown"}
                    onClick={() => setViewMode("markdown")}
                    className={`px-2 py-1 rounded-control border theme-label theme-interactive ${
                      viewMode === "markdown"
                        ? isSynthwave
                          ? "border-status-success text-status-success bg-surface-raised"
                          : "border-ink bg-ink text-accent-ink"
                        : "border-rule bg-surface text-ink-muted hover:text-ink"
                    }`}
                  >
                    EDIT PLAN.MD
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void openPlanInPreview()}
                  className={secondaryBtnClass}
                  title="Open PLAN.md in center Shiki preview tab"
                >
                  PREVIEW
                </button>
              </div>

              {/* Approval Gate Controls */}
              <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-rule">
                {!plan.approved ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void approvePlan()}
                    className={`${primaryBtnClass} flex-1`}
                  >
                    APPROVE PLAN
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void unapprovePlan()}
                    className={secondaryBtnClass}
                  >
                    EDIT DRAFT
                  </button>
                )}

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setShowReplanComposer((v) => !v)}
                  className={secondaryBtnClass}
                >
                  RE-PLAN
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={clearPlan}
                  className={secondaryBtnClass}
                  title="Clear current plan from sidebar"
                >
                  CLEAR
                </button>
              </div>
            </div>

            {/* Raw PLAN.md Editor Mode */}
            {viewMode === "markdown" ? (
              <div className={`${cardClass} flex flex-col gap-2.5`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="theme-label text-ink-muted">PLAN.MD SOURCE (ROUND-TRIP)</span>
                  <span className="font-mono text-label text-ink-muted">
                    {draftMarkdown.split("\n").length} lines
                  </span>
                </div>

                <textarea
                  aria-label="Edit PLAN.md markdown"
                  rows={16}
                  value={draftMarkdown}
                  disabled={isBusy}
                  onChange={(e) => {
                    setDraftMarkdown(e.target.value);
                    if (markdownError) setMarkdownError(null);
                  }}
                  className={`${inputBoxClass} font-mono text-[12px] leading-relaxed`}
                />

                {markdownError && (
                  <div className="text-caption text-status-error leading-snug">{markdownError}</div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleSaveMarkdown()}
                    className={`${primaryBtnClass} flex-1`}
                  >
                    SAVE PLAN.MD
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setDraftMarkdown(planMarkdown);
                      setMarkdownError(null);
                    }}
                    className={secondaryBtnClass}
                  >
                    REVERT
                  </button>
                </div>
              </div>
            ) : (
              /* Structured Step List */
              <div className="flex flex-col gap-2.5">
                {plan.steps.map((step, index) => {
                  const expanded = isStepExpanded(step, index);
                  const isActiveStep = activeStepId === step.id;
                  const canRunStep = plan.approved && !isBusy && !piStreaming;
                  const canReviewStep = plan.approved && !isBusy && !piStreaming;

                  return (
                    <article
                      key={step.id}
                      aria-label={`Plan step ${step.id}: ${step.title}`}
                      className={`${cardClass} flex flex-col gap-2.5 ${
                        isActiveStep && isSynthwave ? "border-status-running theme-glow-running" : ""
                      }`}
                    >
                      {/* Step Header Row */}
                      <button
                        type="button"
                        onClick={() => toggleStepExpanded(step.id)}
                        aria-expanded={expanded}
                        className="w-full text-left flex items-start justify-between gap-2 group"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <span className="font-mono text-caption text-ink-muted shrink-0 pt-0.5">
                            {stepCheckboxGlyph(step.status)}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono text-label text-ink-muted">{step.id}</span>
                              <span className="text-caption font-medium text-ink group-hover:text-accent theme-interactive break-words">
                                {step.title}
                              </span>
                            </div>
                          </div>
                        </div>

                        <span
                          className={`theme-label px-1.5 py-0.5 rounded-control border shrink-0 ${statusPillClass(
                            step.status
                          )}`}
                        >
                          {stepStatusLabel(step.status)}
                        </span>
                      </button>

                      {/* Expanded Body */}
                      {expanded && (
                        <div className="flex flex-col gap-2.5 pt-2 border-t border-rule">
                          {step.description && (
                            <p className="text-caption text-ink-soft m-0 leading-relaxed whitespace-pre-wrap">
                              {step.description}
                            </p>
                          )}

                          {/* Target Files */}
                          {step.files.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 items-center">
                              <span className="theme-label text-ink-muted mr-0.5">FILES</span>
                              {step.files.map((filePath) => (
                                <button
                                  key={filePath}
                                  type="button"
                                  onClick={() => handleOpenRelativeFile(filePath)}
                                  title={`Open ${filePath} in preview`}
                                  className="px-1.5 py-0.5 rounded-control border border-rule bg-surface-subtle font-mono text-[11px] text-ink hover:border-ink hover:text-accent theme-interactive max-w-full truncate"
                                >
                                  {filePath}
                                </button>
                              ))}
                            </div>
                          )}

                          {/* Verify Command (metadata preserved for Stage 6) */}
                          {step.verify && (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="theme-label text-ink-muted">VERIFY</span>
                              <code className="px-1.5 py-0.5 rounded-control border border-rule bg-terminal-bg text-terminal-text font-mono text-[11px] break-all">
                                {step.verify}
                              </code>
                            </div>
                          )}

                          {/* Acceptance Criteria */}
                          {step.acceptance.length > 0 && (
                            <div className="flex flex-col gap-1">
                              <span className="theme-label text-ink-muted">ACCEPTANCE</span>
                              <ul className="m-0 pl-4 list-disc text-caption text-ink-soft space-y-0.5">
                                {step.acceptance.map((criterion, idx) => (
                                  <li key={`${step.id}-acc-${idx}`}>{criterion}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* Single-Step Action Controls */}
                          {plan.approved ? (
                            <div className="flex items-center gap-2 pt-1 flex-wrap">
                              <button
                                type="button"
                                disabled={!canRunStep}
                                onClick={() => void runStep(step.id)}
                                className={`${primaryBtnClass} flex-1`}
                              >
                                {isActiveStep && phase === "executing"
                                  ? "RUNNING IN PI…"
                                  : step.status === "failed"
                                    ? "RE-RUN WITH FIXES"
                                    : step.status === "passed"
                                      ? "RE-RUN STEP"
                                      : "RUN STEP"}
                              </button>

                              <button
                                type="button"
                                disabled={!canReviewStep}
                                onClick={() => void reviewStep(step.id)}
                                className={secondaryBtnClass}
                                title="Run Claude code review against current workspace diff"
                              >
                                {isActiveStep && phase === "reviewing" ? "REVIEWING…" : "REVIEW"}
                              </button>
                            </div>
                          ) : (
                            <div className="text-caption text-ink-muted italic">
                              Approve PLAN.md above to unlock step execution.
                            </div>
                          )}

                          {/* Claude Review Result Card */}
                          {step.review && (
                            <div
                              className={`${subtleCardClass} flex flex-col gap-2 ${
                                step.review.verdict === "FAIL"
                                  ? "border-status-error"
                                  : isSynthwave
                                    ? "border-status-success"
                                    : "border-rule-strong"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span
                                  className={`theme-label px-1.5 py-0.5 rounded-control border ${
                                    step.review.verdict === "PASS"
                                      ? isSynthwave
                                        ? "border-status-success text-status-success bg-surface"
                                        : "border-rule bg-status-success text-status-success-ink"
                                      : "border-status-error bg-status-error text-status-error-ink"
                                  }`}
                                >
                                  VERDICT: {step.review.verdict}
                                </span>
                                <span className="font-mono text-[11px] text-ink-muted">
                                  {step.review.reviewer}
                                </span>
                              </div>

                              <p className="text-caption text-ink m-0 leading-relaxed whitespace-pre-wrap">
                                {step.review.summary}
                              </p>

                              {step.review.diffStat && (
                                <pre className="m-0 p-2 rounded-control border border-rule bg-terminal-bg text-terminal-text font-mono text-[11px] overflow-x-auto whitespace-pre">
                                  {step.review.diffStat}
                                </pre>
                              )}

                              {step.review.issues.length > 0 && (
                                <div className="flex flex-col gap-1">
                                  <span className="theme-label text-status-error">問題</span>
                                  <ul className="m-0 pl-4 list-disc text-caption text-ink-soft space-y-0.5">
                                    {step.review.issues.map((issue, idx) => (
                                      <li key={`${step.id}-issue-${idx}`}>{issue}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {step.review.fixes.length > 0 && (
                                <div className="flex flex-col gap-1">
                                  <span className="theme-label text-ink-muted">修正方案</span>
                                  <ul className="m-0 pl-4 list-disc text-caption text-ink-soft space-y-0.5">
                                    {step.review.fixes.map((fix, idx) => (
                                      <li key={`${step.id}-fix-${idx}`}>{fix}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
