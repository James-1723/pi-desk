import { useEffect, useState } from "react";
import { isTauriRuntime } from "../../pi/transport";
import { useExplorerStore } from "../../store/useExplorerStore";
import { useLayoutStore } from "../../store/useLayoutStore";
import { usePiStore } from "../../store/usePiStore";
import { useWorkflowStore } from "../../store/useWorkflowStore";
import { useTheme } from "../../styles/theme";
import { MAX_MAX_RETRIES, MIN_MAX_RETRIES, summarizePlanProgress } from "../../workflow/retryPolicy";
import { assessCoreStep, REVIEW_POLICY_OPTIONS } from "../../workflow/reviewPolicy";
import type {
  MockOutcomeMode,
  PlanStep,
  PlanStepStatus,
  WorkflowPauseReason,
  WorkflowPhase,
  WorkflowReviewLogEvent,
} from "../../workflow/types";

const WORKFLOW_GUIDE = [
  { step: "01", title: "Plan with Claude", detail: "Generate structured PLAN.md task checklist" },
  { step: "02", title: "Approve PLAN.md", detail: "Inspect or edit Markdown, then unlock execution" },
  {
    step: "03",
    title: "Run, Verify & Retry",
    detail: "Execute one step or Run All with verify command, auto-retry, and Claude review",
  },
] as const;

const MOCK_MODE_OPTIONS: Array<{ value: MockOutcomeMode; label: string }> = [
  { value: "pass", label: "PASS" },
  { value: "fail_once", label: "FAIL×1" },
  { value: "fail", label: "FAIL" },
];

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
    case "verifying":
      return "VERIFYING";
    case "reviewing":
      return "REVIEWING";
    case "paused":
      return "PAUSED";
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
    case "verifying":
      return "VERIFY";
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
    case "verifying":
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

function pauseReasonLabel(reason: WorkflowPauseReason): string {
  switch (reason) {
    case "verify_failed":
      return "VERIFY LIMIT";
    case "review_failed":
      return "REVIEW LIMIT";
    case "pi_exited":
      return "PI EXITED";
  }
}

function reviewLogEventLabel(event: WorkflowReviewLogEvent): string {
  switch (event) {
    case "review_pass":
      return "REVIEW PASS";
    case "review_fail":
      return "REVIEW FAIL";
    case "review_skipped":
      return "REVIEW SKIP";
    case "local_escalate":
      return "LOCAL → CLAUDE";
    case "verify_fail":
      return "VERIFY FAIL";
    case "auto_commit":
      return "AUTO COMMIT";
    case "manual_override":
      return "FORCE PASS";
    case "skipped":
      return "SKIPPED";
  }
}

function formatLogTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return iso;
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
  const activeAttempt = useWorkflowStore((s) => s.activeAttempt);
  const activeMaxAttempts = useWorkflowStore((s) => s.activeMaxAttempts);
  const maxRetries = useWorkflowStore((s) => s.maxRetries);
  const autoRetryEnabled = useWorkflowStore((s) => s.autoRetryEnabled);
  const autoCommitEnabled = useWorkflowStore((s) => s.autoCommitEnabled);
  const reviewPolicy = useWorkflowStore((s) => s.reviewPolicy);
  const localReviewerModel = useWorkflowStore((s) => s.localReviewerModel);
  const localReviewerTemperature = useWorkflowStore((s) => s.localReviewerTemperature);
  const executors = useWorkflowStore((s) => s.executors);
  const defaultExecutorId = useWorkflowStore((s) => s.defaultExecutorId);
  const reviewLog = useWorkflowStore((s) => s.reviewLog);
  const runAllActive = useWorkflowStore((s) => s.runAllActive);
  const pausedState = useWorkflowStore((s) => s.pausedState);
  const resumedInfo = useWorkflowStore((s) => s.resumedInfo);
  const claudePathInfo = useWorkflowStore((s) => s.claudePathInfo);
  const error = useWorkflowStore((s) => s.error);
  const statusNote = useWorkflowStore((s) => s.statusNote);
  const mockVerifyOutcome = useWorkflowStore((s) => s.mockVerifyOutcome);
  const mockReviewOutcome = useWorkflowStore((s) => s.mockReviewOutcome);
  const mockLocalReviewOutcome = useWorkflowStore((s) => s.mockLocalReviewOutcome);

  const refreshClaudePath = useWorkflowStore((s) => s.refreshClaudePath);
  const setGoalInput = useWorkflowStore((s) => s.setGoalInput);
  const setMaxRetries = useWorkflowStore((s) => s.setMaxRetries);
  const setAutoRetryEnabled = useWorkflowStore((s) => s.setAutoRetryEnabled);
  const setAutoCommitEnabled = useWorkflowStore((s) => s.setAutoCommitEnabled);
  const setReviewPolicy = useWorkflowStore((s) => s.setReviewPolicy);
  const setStepExecutor = useWorkflowStore((s) => s.setStepExecutor);
  const setStepCore = useWorkflowStore((s) => s.setStepCore);
  const clearReviewLog = useWorkflowStore((s) => s.clearReviewLog);
  const dismissResumedInfo = useWorkflowStore((s) => s.dismissResumedInfo);
  const setMockVerifyOutcome = useWorkflowStore((s) => s.setMockVerifyOutcome);
  const setMockReviewOutcome = useWorkflowStore((s) => s.setMockReviewOutcome);
  const setMockLocalReviewOutcome = useWorkflowStore((s) => s.setMockLocalReviewOutcome);
  const clearError = useWorkflowStore((s) => s.clearError);
  const generatePlan = useWorkflowStore((s) => s.generatePlan);
  const loadPlanFromDisk = useWorkflowStore((s) => s.loadPlanFromDisk);
  const applyEditedMarkdown = useWorkflowStore((s) => s.applyEditedMarkdown);
  const openPlanInPreview = useWorkflowStore((s) => s.openPlanInPreview);
  const approvePlan = useWorkflowStore((s) => s.approvePlan);
  const unapprovePlan = useWorkflowStore((s) => s.unapprovePlan);
  const verifyStep = useWorkflowStore((s) => s.verifyStep);
  const runStep = useWorkflowStore((s) => s.runStep);
  const runAllSteps = useWorkflowStore((s) => s.runAllSteps);
  const reviewStep = useWorkflowStore((s) => s.reviewStep);
  const retryPausedStep = useWorkflowStore((s) => s.retryPausedStep);
  const skipPausedStep = useWorkflowStore((s) => s.skipPausedStep);
  const forcePassPausedStep = useWorkflowStore((s) => s.forcePassPausedStep);
  const stopPausedWorkflow = useWorkflowStore((s) => s.stopPausedWorkflow);
  const cancelActiveOperation = useWorkflowStore((s) => s.cancelActiveOperation);
  const clearPlan = useWorkflowStore((s) => s.clearPlan);

  const [viewMode, setViewMode] = useState<"steps" | "markdown" | "log">("steps");
  const [draftMarkdown, setDraftMarkdown] = useState(planMarkdown);
  const [markdownError, setMarkdownError] = useState<string | null>(null);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [showReplanComposer, setShowReplanComposer] = useState(false);
  const [retryHint, setRetryHint] = useState("");

  const isBusy =
    phase === "planning" ||
    phase === "executing" ||
    phase === "verifying" ||
    phase === "reviewing";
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

  useEffect(() => {
    if (!pausedState) {
      setRetryHint("");
    }
  }, [pausedState]);

  const toggleStepExpanded = (stepId: string) => {
    setExpandedSteps((prev) => ({
      ...prev,
      [stepId]: prev[stepId] === undefined ? false : !prev[stepId],
    }));
  };

  const isStepExpanded = (step: PlanStep, index: number): boolean => {
    if (expandedSteps[step.id] !== undefined) return expandedSteps[step.id];
    return (
      index === 0 ||
      step.status === "in_progress" ||
      step.status === "verifying" ||
      step.status === "failed" ||
      pausedState?.stepId === step.id ||
      Boolean(step.verifyResult) ||
      Boolean(step.review)
    );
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

  const progress = plan ? summarizePlanProgress(plan.steps) : null;
  const passedCount = progress?.passed ?? 0;
  const skippedCount = progress?.skipped ?? 0;
  const remainingCount = progress?.remaining ?? 0;
  const totalCount = progress?.total ?? 0;
  const coreCount = plan
    ? plan.steps.filter((s, i) => assessCoreStep(s, i, plan.steps.length).isCore).length
    : 0;
  const defaultExecutor =
    executors.find((e) => e.id === defaultExecutorId) ?? executors[0] ?? null;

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
    if (status === "in_progress" || status === "verifying" || status === "awaiting_review") {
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
    if (
      phase === "planning" ||
      phase === "executing" ||
      phase === "verifying" ||
      phase === "reviewing"
    ) {
      return isSynthwave
        ? "border-status-running text-status-running bg-surface-raised theme-glow-running"
        : "border-rule bg-status-running text-status-running-ink";
    }
    if (phase === "paused" || phase === "error") {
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
            <div className="min-w-0 flex items-center gap-2">
              {activeAttempt > 0 && activeMaxAttempts > 0 && (
                <span className="font-mono text-[11px] px-1.5 py-0.5 rounded-control border border-rule bg-surface text-ink shrink-0">
                  {activeAttempt}/{activeMaxAttempts}
                </span>
              )}
              <span className="text-caption text-ink truncate" title={statusNote ?? undefined}>
                {statusNote || "Working…"}
              </span>
            </div>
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

      {/* Retry-Limit Pause Decision Bar */}
      {phase === "paused" && pausedState && (
        <section
          aria-label="Workflow paused decision bar"
          className="shrink-0 px-4 py-3 border-b border-status-error bg-surface-subtle flex flex-col gap-2.5"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="theme-label px-1.5 py-0.5 rounded-control border border-status-error bg-status-error text-status-error-ink shrink-0">
                {pauseReasonLabel(pausedState.reason)}
              </span>
              <span className="font-mono text-label text-ink truncate">
                {pausedState.stepId}
              </span>
            </div>
            <span className="font-mono text-[11px] text-ink-muted shrink-0">
              {pausedState.attemptsUsed}/{pausedState.maxAttempts} tries
            </span>
          </div>

          <p className="text-caption text-ink m-0 leading-snug">{pausedState.message}</p>

          {pausedState.runAllActive && (
            <div className="text-[11px] font-mono text-ink-muted">
              Run All paused — choosing RETRY +1, SKIP, or FORCE PASS resumes remaining steps.
            </div>
          )}

          <input
            type="text"
            aria-label="Optional guidance for Pi retry"
            value={retryHint}
            onChange={(e) => setRetryHint(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                const hint = retryHint.trim();
                setRetryHint("");
                void retryPausedStep(hint || undefined);
              }
            }}
            placeholder="Optional guidance for Pi on RETRY +1…"
            className="w-full px-2.5 py-1.5 rounded-control border border-rule-strong bg-surface text-ink placeholder:text-ink-muted text-caption font-ui focus:border-ink focus-visible:outline-none"
          />

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={piStreaming}
              onClick={() => {
                const hint = retryHint.trim();
                setRetryHint("");
                void retryPausedStep(hint || undefined);
              }}
              className={`${primaryBtnClass} flex-1`}
            >
              RETRY +1
            </button>
            <button
              type="button"
              onClick={() => void skipPausedStep()}
              className={secondaryBtnClass}
              title="Mark step skipped and continue"
            >
              SKIP STEP
            </button>
            <button
              type="button"
              onClick={() => void forcePassPausedStep()}
              className={secondaryBtnClass}
              title="Mark step passed manually and continue"
            >
              FORCE PASS
            </button>
            <button
              type="button"
              onClick={stopPausedWorkflow}
              className={dangerBtnClass}
              title="Stop paused workflow"
            >
              STOP
            </button>
          </div>
        </section>
      )}

      {/* Startup Auto-Resume Banner */}
      {!isBusy && phase !== "paused" && plan && resumedInfo && (
        <section
          aria-label="Restored workflow progress banner"
          className="shrink-0 px-4 py-2.5 border-b border-rule-strong bg-surface-subtle flex flex-col gap-1.5"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`theme-label px-1.5 py-0.5 rounded-control border shrink-0 ${
                  isSynthwave
                    ? "border-status-success text-status-success bg-surface"
                    : "border-ink bg-ink text-accent-ink"
                }`}
              >
                RESUMED
              </span>
              <span className="font-mono text-[11px] text-ink truncate">
                {resumedInfo.source === "plan_json"
                  ? ".pi-plan/plan.json"
                  : resumedInfo.source === "synced"
                    ? "PLAN.md + plan.json"
                    : "PLAN.md"}{" "}
                · {passedCount}/{totalCount} pass
              </span>
            </div>
            <button
              type="button"
              onClick={dismissResumedInfo}
              aria-label="Dismiss resume banner"
              className="theme-label text-ink-muted hover:text-ink shrink-0"
            >
              ×
            </button>
          </div>

          {resumedInfo.interruptedStepIds.length > 0 && (
            <div className="text-[11px] text-ink-soft leading-snug">
              Interrupted step(s){" "}
              <span className="font-mono text-ink">
                {resumedInfo.interruptedStepIds.join(", ")}
              </span>{" "}
              were reset to a resumable state.
            </div>
          )}

          {resumedInfo.warning && (
            <div className="text-[11px] text-status-error leading-snug">{resumedInfo.warning}</div>
          )}

          <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
            {plan.approved && remainingCount > 0 && (
              <button
                type="button"
                disabled={piStreaming}
                onClick={() => void runAllSteps()}
                className={primaryBtnClass}
              >
                {resumedInfo.nextStepId
                  ? `RESUME FROM ${resumedInfo.nextStepId}`
                  : `RESUME ALL (${remainingCount})`}
              </button>
            )}
            {!plan.approved && (
              <button
                type="button"
                onClick={() => void approvePlan()}
                className={primaryBtnClass}
              >
                APPROVE PLAN
              </button>
            )}
            <button
              type="button"
              onClick={dismissResumedInfo}
              className={secondaryBtnClass}
            >
              DISMISS
            </button>
          </div>
        </section>
      )}

      {/* Non-busy status note */}
      {!isBusy && phase !== "paused" && statusNote && (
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

      {/* Mock Mode Verify & Review Toggles (Browser preview only) */}
      {!inTauri && (
        <div className="px-4 py-1.5 border-b border-rule bg-surface flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="theme-label text-ink-muted">MOCK VERIFY</span>
            <div className="flex items-center gap-1" role="group" aria-label="Mock verify command outcome">
              {MOCK_MODE_OPTIONS.map((opt) => (
                <button
                  key={`verify-${opt.value}`}
                  type="button"
                  aria-pressed={mockVerifyOutcome === opt.value}
                  onClick={() => setMockVerifyOutcome(opt.value)}
                  className={`px-1.5 py-0.5 rounded-control border theme-label theme-interactive ${
                    mockVerifyOutcome === opt.value
                      ? opt.value === "fail"
                        ? "border-status-error bg-status-error text-status-error-ink"
                        : isSynthwave
                          ? "border-status-success text-status-success bg-surface-raised"
                          : "border-ink bg-ink text-accent-ink"
                      : "border-rule bg-surface text-ink-muted hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {reviewPolicy === "local-first" && (
            <div className="flex items-center justify-between gap-2">
              <span className="theme-label text-ink-muted">MOCK LOCAL</span>
              <div className="flex items-center gap-1" role="group" aria-label="Mock local LM Studio review outcome">
                {MOCK_MODE_OPTIONS.map((opt) => (
                  <button
                    key={`local-${opt.value}`}
                    type="button"
                    aria-pressed={mockLocalReviewOutcome === opt.value}
                    onClick={() => setMockLocalReviewOutcome(opt.value)}
                    className={`px-1.5 py-0.5 rounded-control border theme-label theme-interactive ${
                      mockLocalReviewOutcome === opt.value
                        ? opt.value === "fail"
                          ? "border-status-error bg-status-error text-status-error-ink"
                          : isSynthwave
                            ? "border-status-success text-status-success bg-surface-raised"
                            : "border-ink bg-ink text-accent-ink"
                        : "border-rule bg-surface text-ink-muted hover:text-ink"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="theme-label text-ink-muted">MOCK REVIEW</span>
            <div className="flex items-center gap-1" role="group" aria-label="Mock Claude review outcome">
              {MOCK_MODE_OPTIONS.map((opt) => (
                <button
                  key={`review-${opt.value}`}
                  type="button"
                  aria-pressed={mockReviewOutcome === opt.value}
                  onClick={() => setMockReviewOutcome(opt.value)}
                  className={`px-1.5 py-0.5 rounded-control border theme-label theme-interactive ${
                    mockReviewOutcome === opt.value
                      ? opt.value === "fail"
                        ? "border-status-error bg-status-error text-status-error-ink"
                        : isSynthwave
                          ? "border-status-success text-status-success bg-surface-raised"
                          : "border-ink bg-ink text-accent-ink"
                      : "border-rule bg-surface text-ink-muted hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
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
                    {skippedCount > 0 ? ` · ${skippedCount} SKIP` : ""}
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
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === "log"}
                    onClick={() => setViewMode("log")}
                    className={`px-2 py-1 rounded-control border theme-label theme-interactive ${
                      viewMode === "log"
                        ? isSynthwave
                          ? "border-status-success text-status-success bg-surface-raised"
                          : "border-ink bg-ink text-accent-ink"
                        : "border-rule bg-surface text-ink-muted hover:text-ink"
                    }`}
                  >
                    LOG ({reviewLog.length})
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

              {/* Auto-Retry, Auto-Commit & Executor Policy Controls */}
              <div className="flex flex-col gap-2 pt-2 border-t border-rule">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoRetryEnabled}
                    disabled={isBusy}
                    onClick={() => setAutoRetryEnabled(!autoRetryEnabled)}
                    className={`px-2 py-0.5 rounded-control border theme-label theme-interactive disabled:opacity-50 ${
                      autoRetryEnabled
                        ? isSynthwave
                          ? "border-status-success text-status-success bg-surface-raised"
                          : "border-ink bg-ink text-accent-ink"
                        : "border-rule bg-surface text-ink-muted hover:text-ink"
                    }`}
                    title="Automatically return failed verify or Claude review feedback to Pi"
                  >
                    AUTO-RETRY: {autoRetryEnabled ? "ON" : "OFF"}
                  </button>

                  <div className="flex items-center gap-1.5">
                    <span className="theme-label text-ink-muted">MAX RETRIES</span>
                    <div className="inline-flex items-center border border-rule-strong rounded-control overflow-hidden">
                      <button
                        type="button"
                        aria-label="Decrease max retries"
                        disabled={isBusy || !autoRetryEnabled || maxRetries <= MIN_MAX_RETRIES}
                        onClick={() => setMaxRetries(maxRetries - 1)}
                        className="px-2 py-0.5 bg-surface text-ink font-mono text-caption enabled:hover:bg-ink enabled:hover:text-accent-ink disabled:text-ink-muted disabled:cursor-not-allowed theme-interactive"
                      >
                        −
                      </button>
                      <span
                        aria-live="polite"
                        className="px-2 py-0.5 bg-surface-subtle font-mono text-caption text-ink border-x border-rule"
                      >
                        {maxRetries}
                      </span>
                      <button
                        type="button"
                        aria-label="Increase max retries"
                        disabled={isBusy || !autoRetryEnabled || maxRetries >= MAX_MAX_RETRIES}
                        onClick={() => setMaxRetries(maxRetries + 1)}
                        className="px-2 py-0.5 bg-surface text-ink font-mono text-caption enabled:hover:bg-ink enabled:hover:text-accent-ink disabled:text-ink-muted disabled:cursor-not-allowed theme-interactive"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoCommitEnabled}
                    disabled={isBusy}
                    onClick={() => setAutoCommitEnabled(!autoCommitEnabled)}
                    className={`px-2 py-0.5 rounded-control border theme-label theme-interactive disabled:opacity-50 ${
                      autoCommitEnabled
                        ? isSynthwave
                          ? "border-status-success text-status-success bg-surface-raised"
                          : "border-ink bg-ink text-accent-ink"
                        : "border-rule bg-surface text-ink-muted hover:text-ink"
                    }`}
                    title="Automatically run git commit after a step passes verify and Claude review"
                  >
                    AUTO-COMMIT: {autoCommitEnabled ? "ON" : "OFF"}
                  </button>

                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="px-2 py-0.5 rounded-control border border-rule bg-surface text-ink-muted hover:text-ink hover:border-ink theme-label theme-interactive"
                    title="Manage Workflow Executors in Settings (⌘,)"
                  >
                    EXECUTORS ({executors.length})
                  </button>
                </div>

                {/* Review Policy Frequency Switcher (every / core-only / local-first) */}
                <div className="flex flex-col gap-1.5 pt-1.5 border-t border-rule">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="theme-label text-ink-muted">REVIEW POLICY</span>
                    <div
                      className="flex items-center gap-1 flex-wrap"
                      role="group"
                      aria-label="Workflow review policy"
                    >
                      {REVIEW_POLICY_OPTIONS.map((opt) => {
                        const active = reviewPolicy === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={active}
                            disabled={isBusy}
                            onClick={() => setReviewPolicy(opt.value)}
                            title={opt.description}
                            className={`px-1.5 py-0.5 rounded-control border theme-label theme-interactive disabled:opacity-50 ${
                              active
                                ? isSynthwave
                                  ? "border-status-success text-status-success bg-surface-raised"
                                  : "border-ink bg-ink text-accent-ink"
                                : "border-rule bg-surface text-ink-muted hover:text-ink"
                            }`}
                          >
                            {opt.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="font-mono text-[10px] text-ink-muted leading-snug">
                    {reviewPolicy === "core-only"
                      ? `Reviews core steps only (${coreCount}/${totalCount} core) · lighter steps auto-pass after verify.`
                      : reviewPolicy === "local-first"
                        ? `LM Studio (${localReviewerModel} · temp ${localReviewerTemperature}) first → Claude on FAIL.`
                        : "Every executed step runs Claude code review after verify."}
                  </div>
                </div>
              </div>

              {/* Approval Gate & Run All Controls */}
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
                  <>
                    <button
                      type="button"
                      disabled={isBusy || piStreaming || remainingCount === 0 || phase === "paused"}
                      onClick={() => void runAllSteps()}
                      className={`${primaryBtnClass} flex-1`}
                      title="Execute all remaining steps sequentially with verify and auto-retry"
                    >
                      {runAllActive
                        ? "RUNNING ALL…"
                        : remainingCount === 0
                          ? "ALL STEPS DONE"
                          : passedCount > 0 || skippedCount > 0
                            ? `RESUME ALL (${remainingCount})`
                            : `RUN ALL (${remainingCount})`}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void unapprovePlan()}
                      className={secondaryBtnClass}
                    >
                      EDIT DRAFT
                    </button>
                  </>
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

            {/* Raw PLAN.md Editor Mode / Review Log Mode / Structured Step List */}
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
            ) : viewMode === "log" ? (
              <div className={`${cardClass} flex flex-col gap-2.5`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="theme-label text-ink-muted">REVIEW & EXECUTION LOG</span>
                  {reviewLog.length > 0 && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void clearReviewLog()}
                      className={secondaryBtnClass}
                    >
                      CLEAR LOG
                    </button>
                  )}
                </div>

                {reviewLog.length === 0 ? (
                  <p className="text-caption text-ink-muted m-0 leading-relaxed">
                    No review or verification log entries yet. Run a step to record executor model,
                    retries, verdicts, and auto-commits.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {reviewLog.map((entry) => {
                      const isFail =
                        entry.event === "review_fail" || entry.event === "verify_fail";
                      const isEscalated = entry.event === "local_escalate";
                      const isPass =
                        entry.event === "review_pass" ||
                        entry.event === "review_skipped" ||
                        entry.event === "auto_commit" ||
                        entry.event === "manual_override";
                      return (
                        <div
                          key={entry.id}
                          className={`${subtleCardClass} flex flex-col gap-1.5 ${
                            isFail
                              ? "border-status-error"
                              : isEscalated
                                ? "border-status-running"
                                : isPass && isSynthwave
                                  ? "border-status-success"
                                  : ""
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-mono text-label text-ink shrink-0">
                                {entry.stepId}
                              </span>
                              <span
                                className={`theme-label px-1.5 py-0.5 rounded-control border shrink-0 ${
                                  isFail
                                    ? "border-status-error bg-status-error text-status-error-ink"
                                    : isEscalated
                                      ? isSynthwave
                                        ? "border-status-running text-status-running bg-surface"
                                        : "border-rule bg-status-running text-status-running-ink"
                                      : isPass
                                        ? isSynthwave
                                          ? "border-status-success text-status-success bg-surface"
                                          : "border-rule bg-status-success text-status-success-ink"
                                        : "border-rule bg-surface text-ink-muted"
                                }`}
                              >
                                {reviewLogEventLabel(entry.event)}
                              </span>
                            </div>
                            <span className="font-mono text-[10px] text-ink-muted shrink-0">
                              {formatLogTime(entry.timestamp)}
                            </span>
                          </div>

                          <div className="font-mono text-[11px] text-ink-soft flex items-center gap-2 flex-wrap">
                            <span>model: {entry.executorModel}</span>
                            <span>
                              · retries: {entry.retries} (try #{entry.attempt})
                            </span>
                            <span>· by: {entry.reviewer}</span>
                            {entry.commitHash && <span>· sha: {entry.commitHash}</span>}
                          </div>

                          <p className="text-caption text-ink m-0 leading-snug whitespace-pre-wrap">
                            {entry.summary}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* Structured Step List */
              <div className="flex flex-col gap-2.5">
                {plan.steps.map((step, index) => {
                  const expanded = isStepExpanded(step, index);
                  const coreAssessment = assessCoreStep(step, index, plan.steps.length);
                  const isActiveStep = activeStepId === step.id;
                  const isPausedStep = phase === "paused" && pausedState?.stepId === step.id;
                  const canRunStep = plan.approved && !isBusy && !piStreaming && phase !== "paused";
                  const canVerifyStep =
                    plan.approved && Boolean(step.verify?.trim()) && !isBusy && phase !== "paused";
                  const canReviewStep =
                    plan.approved && !isBusy && !piStreaming && phase !== "paused";

                  return (
                    <article
                      key={step.id}
                      aria-label={`Plan step ${step.id}: ${step.title}`}
                      className={`${cardClass} flex flex-col gap-2.5 ${
                        isPausedStep
                          ? "border-status-error"
                          : isActiveStep && isSynthwave
                            ? "border-status-running theme-glow-running"
                            : ""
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
                              {reviewPolicy === "core-only" && (
                                <span
                                  className={`font-mono text-[10px] px-1 border ${
                                    coreAssessment.isCore
                                      ? isSynthwave
                                        ? "border-status-success text-status-success bg-surface-subtle"
                                        : "border-ink bg-ink text-accent-ink"
                                      : "border-rule bg-surface-subtle text-ink-muted"
                                  }`}
                                  title={coreAssessment.reason}
                                >
                                  {coreAssessment.isCore ? "CORE" : "LIGHT"}
                                </span>
                              )}
                              {typeof step.attempts === "number" && step.attempts > 0 && (
                                <span
                                  className="font-mono text-[10px] px-1 border border-rule bg-surface-subtle text-ink-muted"
                                  title={`${step.attempts} execution attempt(s)`}
                                >
                                  ×{step.attempts}
                                </span>
                              )}
                              {step.commitHash && (
                                <span
                                  className="font-mono text-[10px] px-1 border border-rule bg-surface-subtle text-ink"
                                  title={`Auto-committed ${step.commitHash}`}
                                >
                                  {step.commitHash}
                                </span>
                              )}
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

                          {/* Per-Step Executor Selector */}
                          <div className="flex items-center gap-2 flex-wrap">
                            <label
                              htmlFor={`step-executor-${step.id}`}
                              className="theme-label text-ink-muted shrink-0"
                            >
                              EXECUTOR
                            </label>
                            <select
                              id={`step-executor-${step.id}`}
                              aria-label={`Executor for step ${step.id}`}
                              disabled={isBusy}
                              value={step.executor ?? ""}
                              onChange={(e) =>
                                void setStepExecutor(step.id, e.target.value || undefined)
                              }
                              className="flex-1 min-w-[160px] px-2 py-1 rounded-control border border-rule-strong bg-surface text-ink font-mono text-[11px] disabled:opacity-50 focus:border-ink focus-visible:outline-none"
                            >
                              <option value="">
                                Default ({defaultExecutor ? defaultExecutor.label : "Active Pi Model"})
                              </option>
                              {executors.map((exec) => (
                                <option key={exec.id} value={exec.id}>
                                  {exec.label}
                                  {exec.provider && exec.modelId
                                    ? ` (${exec.provider}/${exec.modelId})`
                                    : ""}
                                </option>
                              ))}
                              {step.executor && !executors.some((e) => e.id === step.executor) && (
                                <option value={step.executor}>Custom: {step.executor}</option>
                              )}
                            </select>
                          </div>

                          {/* Per-Step Core Classification (for core-only review policy) */}
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="theme-label text-ink-muted shrink-0">SCOPE</span>
                              <span
                                className="font-mono text-[11px] text-ink-soft truncate"
                                title={coreAssessment.reason}
                              >
                                {coreAssessment.isCore ? "Core" : "Light"} (
                                {coreAssessment.explicit ? "explicit" : "auto"})
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void setStepCore(step.id, !coreAssessment.isCore)}
                                className="px-1.5 py-0.5 rounded-control border border-rule bg-surface text-ink-muted hover:text-ink hover:border-ink theme-label theme-interactive disabled:opacity-50"
                                title="Toggle whether this step is reviewed under core-only policy"
                              >
                                {coreAssessment.isCore ? "SET LIGHT" : "SET CORE"}
                              </button>
                              {coreAssessment.explicit && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void setStepCore(step.id, undefined)}
                                  className="px-1.5 py-0.5 rounded-control border border-rule bg-surface text-ink-muted hover:text-ink theme-label theme-interactive disabled:opacity-50"
                                  title="Reset to automatic core detection"
                                >
                                  AUTO
                                </button>
                              )}
                            </div>
                          </div>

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
                                  : isActiveStep && phase === "verifying"
                                    ? "VERIFYING…"
                                    : isActiveStep && phase === "reviewing"
                                      ? "REVIEWING…"
                                      : step.status === "failed"
                                        ? "RE-RUN WITH FIXES"
                                        : step.status === "passed"
                                          ? "RE-RUN STEP"
                                          : "RUN STEP"}
                              </button>

                              {step.verify && (
                                <button
                                  type="button"
                                  disabled={!canVerifyStep}
                                  onClick={() => void verifyStep(step.id)}
                                  className={secondaryBtnClass}
                                  title={`Run verify command: ${step.verify}`}
                                >
                                  {isActiveStep && phase === "verifying" ? "VERIFYING…" : "VERIFY"}
                                </button>
                              )}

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

                          {/* Verify Command Result Card */}
                          {step.verifyResult && (
                            <div
                              className={`${subtleCardClass} flex flex-col gap-2 ${
                                !step.verifyResult.passed
                                  ? "border-status-error"
                                  : isSynthwave
                                    ? "border-status-success"
                                    : "border-rule-strong"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span
                                  className={`theme-label px-1.5 py-0.5 rounded-control border ${
                                    step.verifyResult.passed
                                      ? isSynthwave
                                        ? "border-status-success text-status-success bg-surface"
                                        : "border-rule bg-status-success text-status-success-ink"
                                      : "border-status-error bg-status-error text-status-error-ink"
                                  }`}
                                >
                                  VERIFY: {step.verifyResult.passed ? "PASS" : "FAIL"}
                                </span>
                                <span className="font-mono text-[11px] text-ink-muted">
                                  {step.verifyResult.timedOut
                                    ? "TIMEOUT"
                                    : `exit ${step.verifyResult.exitCode ?? "?"}`}{" "}
                                  · {step.verifyResult.durationMs}ms
                                </span>
                              </div>

                              <code className="font-mono text-[11px] text-ink-soft break-all">
                                $ {step.verifyResult.command}
                              </code>

                              {step.verifyResult.output && (
                                <pre className="m-0 p-2 rounded-control border border-rule bg-terminal-bg text-terminal-text font-mono text-[11px] max-h-40 overflow-auto whitespace-pre-wrap break-words">
                                  {step.verifyResult.output}
                                </pre>
                              )}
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

                              {(step.review.executorModel ||
                                step.review.retries !== undefined ||
                                step.commitHash) && (
                                <div className="font-mono text-[11px] text-ink-muted flex items-center gap-2 flex-wrap">
                                  {step.review.executorModel && (
                                    <span>model: {step.review.executorModel}</span>
                                  )}
                                  {step.review.retries !== undefined && (
                                    <span>
                                      · retries: {step.review.retries}
                                      {step.review.attempt !== undefined
                                        ? ` (try #${step.review.attempt})`
                                        : ""}
                                    </span>
                                  )}
                                  {step.commitHash && <span>· commit: {step.commitHash}</span>}
                                </div>
                              )}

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
