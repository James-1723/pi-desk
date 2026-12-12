import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import {
  getMockWorkspaceFileContent,
  upsertMockWorkspaceFile,
} from "../explorer/mockWorkspace";
import { isTauriRuntime } from "../pi/transport";
import {
  mockClaudeGeneratePlan,
  mockClaudeReviewStep,
  mockGetStepDiff,
} from "../workflow/mockClaude";
import {
  buildStepExecutionPrompt,
  formatCanonicalReviewRawOutput,
  normalizeClaudePlanPayload,
  parsePlanFromMarkdown,
  serializePlanToMarkdown,
} from "../workflow/planCodec";
import type {
  ClaudePathInfo,
  ClaudePlanPayload,
  ClaudeReviewPayload,
  PlanStep,
  PlanStepStatus,
  StepReviewResult,
  WorkflowPhase,
  WorkflowPlan,
  WorkflowPlanFileReadPayload,
  WorkflowPlanFileWritePayload,
  WorkflowStepDiffPayload,
} from "../workflow/types";
import { useExplorerStore } from "./useExplorerStore";
import { usePiStore } from "./usePiStore";
import { useSessionHistoryStore } from "./useSessionHistoryStore";

interface WorkflowStoreState {
  cwd: string;
  phase: WorkflowPhase;
  goalInput: string;
  plan: WorkflowPlan | null;
  planMarkdown: string;
  planFilePath: string | null;
  existingPlanDetected: boolean;
  activeStepId: string | null;
  claudePathInfo: ClaudePathInfo | null;
  error: string | null;
  statusNote: string | null;
  mockReviewOutcome: "pass" | "fail";

  syncWorkspace: (cwd: string) => Promise<void>;
  refreshClaudePath: () => Promise<void>;
  setCustomClaudePath: (path: string | null) => Promise<void>;
  setGoalInput: (goal: string) => void;
  setMockReviewOutcome: (outcome: "pass" | "fail") => void;
  clearError: () => void;

  generatePlan: (goalOverride?: string) => Promise<void>;
  loadPlanFromDisk: () => Promise<void>;
  applyEditedMarkdown: (rawMarkdown: string) => Promise<string | null>;
  openPlanInPreview: () => Promise<void>;
  approvePlan: () => Promise<void>;
  unapprovePlan: () => Promise<void>;
  runStep: (stepId: string) => Promise<void>;
  reviewStep: (stepId: string, executionSummary?: string) => Promise<void>;
  cancelActiveOperation: () => Promise<void>;
  clearPlan: () => void;
}

let activeMockAbortController: AbortController | null = null;
let activePiWaitCancel: (() => void) | null = null;

function formatError(err: unknown): string {
  if (typeof err === "object" && err && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  if (err instanceof Error) return err.message;
  return String(err);
}

function derivePhaseFromPlan(plan: WorkflowPlan): WorkflowPhase {
  if (!plan.approved) return "draft";
  const allDone =
    plan.steps.length > 0 &&
    plan.steps.every((step) => step.status === "passed" || step.status === "skipped");
  return allDone ? "completed" : "approved";
}

function joinWorkspacePath(cwd: string, rel: string): string {
  return `${cwd.replace(/\/+$/, "")}/${rel.replace(/^\/+/, "")}`;
}

function extractLatestAssistantSummary(): string {
  const { messages } = usePiStore.getState();
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.role === "assistant") {
      const text = msg.blocks
        .filter((b) => b.type === "text" && b.text)
        .map((b) => b.text ?? "")
        .join("\n")
        .trim();
      if (text) return text.slice(0, 4000);
    }
  }
  return "";
}

async function persistPlanFiles(
  cwd: string,
  plan: WorkflowPlan
): Promise<{ markdown: string; planMdPath: string }> {
  const markdown = serializePlanToMarkdown(plan);
  const planJson = JSON.stringify(plan, null, 2);

  if (isTauriRuntime()) {
    const written = await invoke<WorkflowPlanFileWritePayload>("workflow_write_plan", {
      cwd,
      markdown,
      planJson,
    });
    const explorer = useExplorerStore.getState();
    void explorer.refresh();
    const existingTab = explorer.openTabs.find(
      (t) => t.relativePath === "PLAN.md" || t.path === written.planMdPath
    );
    if (existingTab) {
      void explorer.refreshOpenTab(existingTab.path);
    }
    return { markdown, planMdPath: written.planMdPath };
  }

  // Browser Mock mode: sync into virtual mock workspace so Explorer & Shiki preview stay live
  upsertMockWorkspaceFile("PLAN.md", markdown, "M");
  const planMdPath = joinWorkspacePath(cwd, "PLAN.md");
  const explorer = useExplorerStore.getState();
  await explorer.refresh();
  const existingTab = explorer.openTabs.find(
    (t) => t.relativePath === "PLAN.md" || t.path === planMdPath
  );
  if (existingTab) {
    await explorer.refreshOpenTab(existingTab.path);
  }
  return { markdown, planMdPath };
}

function waitForPiRunSettlement(
  baselineSettledSeq: number
): Promise<{ outcome: "settled" | "aborted" | "exited" | "cancelled"; stopReason: string | null }> {
  return new Promise((resolve) => {
    let finished = false;
    let sawStreaming = usePiStore.getState().isStreaming;

    const cleanup = () => {
      if (finished) return;
      finished = true;
      unsub();
      clearTimeout(timeoutId);
      if (activePiWaitCancel === cancelFn) {
        activePiWaitCancel = null;
      }
    };

    const cancelFn = () => {
      cleanup();
      resolve({ outcome: "cancelled", stopReason: "aborted" });
    };
    activePiWaitCancel = cancelFn;

    const timeoutId = setTimeout(() => {
      cleanup();
      resolve({ outcome: "aborted", stopReason: "timeout" });
    }, 15 * 60 * 1000);

    const checkState = (state: ReturnType<typeof usePiStore.getState>) => {
      if (state.isStreaming) {
        sawStreaming = true;
      }
      if (state.connectionStatus === "exited" || state.connectionStatus === "not_found") {
        cleanup();
        resolve({ outcome: "exited", stopReason: state.lastStopReason });
        return;
      }
      if (state.agentSettledSeq > baselineSettledSeq) {
        cleanup();
        if (state.lastStopReason === "aborted") {
          resolve({ outcome: "aborted", stopReason: state.lastStopReason });
        } else {
          resolve({ outcome: "settled", stopReason: state.lastStopReason });
        }
        return;
      }
      if (sawStreaming && !state.isStreaming) {
        cleanup();
        resolve({
          outcome: state.lastStopReason === "aborted" ? "aborted" : "settled",
          stopReason: state.lastStopReason,
        });
      }
    };

    const unsub = usePiStore.subscribe((state) => {
      checkState(state);
    });

    // Check immediately in case synchronous transition already happened
    checkState(usePiStore.getState());
  });
}

export const useWorkflowStore = create<WorkflowStoreState>((set, get) => ({
  cwd: "",
  phase: "idle",
  goalInput: "",
  plan: null,
  planMarkdown: "",
  planFilePath: null,
  existingPlanDetected: false,
  activeStepId: null,
  claudePathInfo: null,
  error: null,
  statusNote: null,
  mockReviewOutcome: "pass",

  syncWorkspace: async (cwd: string) => {
    const trimmed = cwd.trim();
    if (!trimmed) return;
    const cwdChanged = get().cwd !== trimmed;

    if (cwdChanged) {
      if (activeMockAbortController) {
        activeMockAbortController.abort();
        activeMockAbortController = null;
      }
      if (activePiWaitCancel) {
        activePiWaitCancel();
        activePiWaitCancel = null;
      }
      set({
        cwd: trimmed,
        phase: "idle",
        plan: null,
        planMarkdown: "",
        planFilePath: null,
        existingPlanDetected: false,
        activeStepId: null,
        error: null,
        statusNote: null,
      });
    }

    await get().refreshClaudePath();

    if (isTauriRuntime()) {
      try {
        const res = await invoke<WorkflowPlanFileReadPayload>("workflow_read_plan", {
          cwd: trimmed,
        });
        set({
          existingPlanDetected: res.exists,
          planFilePath: res.exists ? res.path : null,
        });
      } catch {
        set({ existingPlanDetected: false });
      }
    } else {
      const mockPlan = getMockWorkspaceFileContent("PLAN.md");
      set({
        existingPlanDetected: Boolean(mockPlan),
        planFilePath: mockPlan ? joinWorkspacePath(trimmed, "PLAN.md") : null,
      });
    }
  },

  refreshClaudePath: async () => {
    if (isTauriRuntime()) {
      try {
        const info = await invoke<ClaudePathInfo>("resolve_claude_path");
        set({ claudePathInfo: info });
      } catch {
        // Non-fatal
      }
    } else {
      set({
        claudePathInfo: {
          path: null,
          customPath: null,
          mergedPath: "",
        },
      });
    }
  },

  setCustomClaudePath: async (path: string | null) => {
    if (!isTauriRuntime()) return;
    try {
      const info = await invoke<ClaudePathInfo>("set_custom_claude_path", { path });
      set({ claudePathInfo: info, error: null });
    } catch (err) {
      set({ error: formatError(err) });
    }
  },

  setGoalInput: (goal: string) => set({ goalInput: goal }),
  setMockReviewOutcome: (outcome: "pass" | "fail") => set({ mockReviewOutcome: outcome }),
  clearError: () => set({ error: null }),

  generatePlan: async (goalOverride?: string) => {
    const goal = (goalOverride ?? get().goalInput).trim();
    const cwd = get().cwd || usePiStore.getState().cwd;
    if (!goal) {
      set({ error: "Please enter a goal before planning with Claude." });
      return;
    }
    if (!cwd) {
      set({ error: "No active workspace directory." });
      return;
    }

    const { phase, planMarkdown } = get();
    if (phase === "planning" || phase === "executing" || phase === "reviewing") {
      return;
    }

    set({
      cwd,
      goalInput: goal,
      phase: "planning",
      activeStepId: null,
      error: null,
      statusNote: isTauriRuntime()
        ? "Running `claude -p` to generate structured PLAN.md…"
        : "Simulating Claude planner in Mock mode…",
    });

    try {
      let nextPlan: WorkflowPlan;

      if (isTauriRuntime()) {
        const payload = await invoke<ClaudePlanPayload>("claude_generate_plan", {
          cwd,
          goal,
          existingPlanMd: planMarkdown.trim() ? planMarkdown : null,
        });
        nextPlan = normalizeClaudePlanPayload(
          payload.planJson,
          goal,
          payload.model || "claude"
        );
      } else {
        activeMockAbortController = new AbortController();
        nextPlan = await mockClaudeGeneratePlan(goal, activeMockAbortController.signal);
        activeMockAbortController = null;
      }

      const { markdown, planMdPath } = await persistPlanFiles(cwd, nextPlan);

      set({
        plan: nextPlan,
        planMarkdown: markdown,
        planFilePath: planMdPath,
        existingPlanDetected: true,
        phase: "draft",
        error: null,
        statusNote: `Generated ${nextPlan.steps.length} steps → PLAN.md. Review or edit before approving.`,
      });
    } catch (err) {
      activeMockAbortController = null;
      const prevPlan = get().plan;
      set({
        phase: prevPlan ? derivePhaseFromPlan(prevPlan) : "idle",
        error: formatError(err),
        statusNote: null,
      });
    }
  },

  loadPlanFromDisk: async () => {
    const cwd = get().cwd || usePiStore.getState().cwd;
    if (!cwd) return;

    try {
      let content: string | null = null;
      let filePath = joinWorkspacePath(cwd, "PLAN.md");

      if (isTauriRuntime()) {
        const res = await invoke<WorkflowPlanFileReadPayload>("workflow_read_plan", { cwd });
        content = res.content;
        filePath = res.path;
      } else {
        content = getMockWorkspaceFileContent("PLAN.md");
      }

      if (!content) {
        set({
          existingPlanDetected: false,
          error: "No PLAN.md found in current workspace.",
        });
        return;
      }

      const parsed = parsePlanFromMarkdown(content);
      const canonical = serializePlanToMarkdown(parsed);
      set({
        plan: parsed,
        planMarkdown: canonical,
        planFilePath: filePath,
        goalInput: parsed.goal || get().goalInput,
        existingPlanDetected: true,
        phase: derivePhaseFromPlan(parsed),
        error: null,
        statusNote: `Loaded PLAN.md (${parsed.steps.length} steps).`,
      });
    } catch (err) {
      set({ error: `Failed to parse PLAN.md: ${formatError(err)}` });
    }
  },

  applyEditedMarkdown: async (rawMarkdown: string) => {
    const cwd = get().cwd || usePiStore.getState().cwd;
    try {
      const parsed = parsePlanFromMarkdown(rawMarkdown);
      const updated: WorkflowPlan = {
        ...parsed,
        updatedAt: new Date().toISOString(),
      };
      const { markdown, planMdPath } = await persistPlanFiles(cwd, updated);
      set({
        plan: updated,
        planMarkdown: markdown,
        planFilePath: planMdPath,
        goalInput: updated.goal || get().goalInput,
        existingPlanDetected: true,
        phase: derivePhaseFromPlan(updated),
        error: null,
        statusNote: "Saved edited PLAN.md (round-trip verified).",
      });
      return null;
    } catch (err) {
      const msg = formatError(err);
      set({ error: `PLAN.md validation error: ${msg}` });
      return msg;
    }
  },

  openPlanInPreview: async () => {
    const cwd = get().cwd || usePiStore.getState().cwd;
    const planFilePath = get().planFilePath || joinWorkspacePath(cwd, "PLAN.md");
    await useExplorerStore.getState().openFile({
      name: "PLAN.md",
      path: planFilePath,
      relativePath: "PLAN.md",
    });
  },

  approvePlan: async () => {
    const { plan, cwd } = get();
    if (!plan) return;
    const activeCwd = cwd || usePiStore.getState().cwd;
    const now = new Date().toISOString();
    const approvedPlan: WorkflowPlan = {
      ...plan,
      approved: true,
      approvedAt: now,
      updatedAt: now,
    };

    try {
      const { markdown, planMdPath } = await persistPlanFiles(activeCwd, approvedPlan);
      set({
        plan: approvedPlan,
        planMarkdown: markdown,
        planFilePath: planMdPath,
        phase: derivePhaseFromPlan(approvedPlan),
        error: null,
        statusNote: "Plan approved. Click RUN STEP on any step to execute with Pi.",
      });
    } catch (err) {
      set({ error: `Failed to save approved PLAN.md: ${formatError(err)}` });
    }
  },

  unapprovePlan: async () => {
    const { plan, cwd, phase } = get();
    if (!plan || phase === "executing" || phase === "reviewing") return;
    const activeCwd = cwd || usePiStore.getState().cwd;
    const draftPlan: WorkflowPlan = {
      ...plan,
      approved: false,
      updatedAt: new Date().toISOString(),
    };
    delete draftPlan.approvedAt;

    try {
      const { markdown, planMdPath } = await persistPlanFiles(activeCwd, draftPlan);
      set({
        plan: draftPlan,
        planMarkdown: markdown,
        planFilePath: planMdPath,
        phase: "draft",
        error: null,
        statusNote: "Plan returned to draft mode for editing.",
      });
    } catch (err) {
      set({ error: formatError(err) });
    }
  },

  runStep: async (stepId: string) => {
    const { plan, phase, cwd } = get();
    if (!plan || !plan.approved) {
      set({ error: "Approve the plan before executing a step." });
      return;
    }
    if (phase === "planning" || phase === "executing" || phase === "reviewing") {
      return;
    }

    const piState = usePiStore.getState();
    if (piState.isStreaming) {
      set({ error: "Pi Coding Agent is currently busy. Wait for the active turn to finish." });
      return;
    }
    if (
      piState.connectionStatus === "not_found" ||
      piState.connectionStatus === "exited" ||
      piState.connectionStatus === "connecting"
    ) {
      set({ error: "Pi Coding Agent is not connected." });
      return;
    }

    const targetStep = plan.steps.find((s) => s.id === stepId);
    if (!targetStep) return;

    const activeCwd = cwd || piState.cwd;
    const updateStepStatus = async (
      status: PlanStepStatus,
      review?: StepReviewResult
    ): Promise<WorkflowPlan | null> => {
      const latest = get().plan;
      if (!latest) return null;
      const updatedPlan: WorkflowPlan = {
        ...latest,
        updatedAt: new Date().toISOString(),
        steps: latest.steps.map((s) =>
          s.id === stepId
            ? {
                ...s,
                status,
                ...(review !== undefined ? { review } : {}),
              }
            : s
        ),
      };
      const { markdown, planMdPath } = await persistPlanFiles(activeCwd, updatedPlan);
      set({
        plan: updatedPlan,
        planMarkdown: markdown,
        planFilePath: planMdPath,
      });
      return updatedPlan;
    };

    try {
      // Focus Chat tab so the user can watch Pi execute live
      useExplorerStore.getState().setActiveCenterTab("chat");
      useSessionHistoryStore.getState().clearPreview();

      await updateStepStatus("in_progress");
      set({
        phase: "executing",
        activeStepId: stepId,
        error: null,
        statusNote: `Executing ${stepId} with Pi Coding Agent…`,
      });

      const baselineSeq = usePiStore.getState().agentSettledSeq;
      const stepPrompt = buildStepExecutionPrompt(plan, targetStep);

      const waitPromise = waitForPiRunSettlement(baselineSeq);
      await usePiStore.getState().sendPrompt(stepPrompt, []);
      const settled = await waitPromise;

      if (settled.outcome === "aborted" || settled.outcome === "cancelled") {
        const revertedStatus: PlanStepStatus =
          targetStep.review?.verdict === "FAIL" ? "failed" : "pending";
        const updated = await updateStepStatus(revertedStatus);
        set({
          phase: updated ? derivePhaseFromPlan(updated) : "approved",
          activeStepId: null,
          statusNote: `Step ${stepId} execution aborted.`,
        });
        return;
      }

      if (settled.outcome === "exited") {
        await updateStepStatus("failed");
        set({
          phase: "approved",
          activeStepId: null,
          error: "Pi process exited before finishing the step.",
          statusNote: null,
        });
        return;
      }

      const executionSummary = extractLatestAssistantSummary();
      await updateStepStatus("awaiting_review");
      set({
        statusNote: `Pi finished ${stepId}. Starting Claude review…`,
      });

      await get().reviewStep(stepId, executionSummary);
    } catch (err) {
      const curPlan = get().plan;
      set({
        phase: curPlan ? derivePhaseFromPlan(curPlan) : "idle",
        activeStepId: null,
        error: formatError(err),
        statusNote: null,
      });
    }
  },

  reviewStep: async (stepId: string, executionSummary?: string) => {
    const { plan, cwd } = get();
    if (!plan) return;

    const targetStep: PlanStep | undefined = plan.steps.find((s) => s.id === stepId);
    if (!targetStep) return;

    const activeCwd = cwd || usePiStore.getState().cwd;
    set({
      phase: "reviewing",
      activeStepId: stepId,
      error: null,
      statusNote: isTauriRuntime()
        ? `Running Claude code review on ${stepId}…`
        : `Simulating Claude code review on ${stepId}…`,
    });

    try {
      let diffPayload: WorkflowStepDiffPayload;
      if (isTauriRuntime()) {
        diffPayload = await invoke<WorkflowStepDiffPayload>("workflow_get_step_diff", {
          cwd: activeCwd,
        });
      } else {
        diffPayload = mockGetStepDiff(targetStep);
      }

      const summaryInput = executionSummary ?? extractLatestAssistantSummary();
      let reviewResult: StepReviewResult;

      if (isTauriRuntime()) {
        const res = await invoke<ClaudeReviewPayload>("claude_review_step", {
          request: {
            cwd: activeCwd,
            planTitle: plan.title,
            planGoal: plan.goal,
            stepId: targetStep.id,
            stepTitle: targetStep.title,
            stepDescription: targetStep.description,
            stepFiles: targetStep.files,
            stepAcceptance: targetStep.acceptance,
            executionSummary: summaryInput,
            diffText: diffPayload.diffText,
            diffStat: diffPayload.diffStat,
          },
        });
        reviewResult = {
          verdict: res.verdict === "PASS" ? "PASS" : "FAIL",
          summary: res.summary,
          issues: res.issues,
          fixes: res.fixes,
          rawOutput:
            res.rawOutput ||
            formatCanonicalReviewRawOutput(
              res.verdict === "PASS" ? "PASS" : "FAIL",
              res.summary,
              res.issues,
              res.fixes
            ),
          reviewer: res.reviewer || "claude",
          reviewedAt: new Date().toISOString(),
          ...(diffPayload.diffStat ? { diffStat: diffPayload.diffStat } : {}),
        };
      } else {
        activeMockAbortController = new AbortController();
        reviewResult = await mockClaudeReviewStep(targetStep, {
          outcome: get().mockReviewOutcome,
          diffStat: diffPayload.diffStat,
          signal: activeMockAbortController.signal,
        });
        activeMockAbortController = null;
      }

      const latestPlan = get().plan;
      if (!latestPlan) return;

      const nextStatus: PlanStepStatus = reviewResult.verdict === "PASS" ? "passed" : "failed";
      const updatedPlan: WorkflowPlan = {
        ...latestPlan,
        updatedAt: new Date().toISOString(),
        steps: latestPlan.steps.map((s) =>
          s.id === stepId
            ? {
                ...s,
                status: nextStatus,
                review: reviewResult,
              }
            : s
        ),
      };

      const { markdown, planMdPath } = await persistPlanFiles(activeCwd, updatedPlan);
      const nextPhase = derivePhaseFromPlan(updatedPlan);

      set({
        plan: updatedPlan,
        planMarkdown: markdown,
        planFilePath: planMdPath,
        phase: nextPhase,
        activeStepId: null,
        error: null,
        statusNote:
          reviewResult.verdict === "PASS"
            ? `${stepId} passed Claude review (VERDICT: PASS).`
            : `${stepId} failed Claude review (VERDICT: FAIL). Review issues and re-run.`,
      });
    } catch (err) {
      activeMockAbortController = null;
      const curPlan = get().plan;
      set({
        phase: curPlan ? derivePhaseFromPlan(curPlan) : "idle",
        activeStepId: null,
        error: formatError(err),
        statusNote: null,
      });
    }
  },

  cancelActiveOperation: async () => {
    const { phase } = get();
    if (phase === "planning" || phase === "reviewing") {
      if (isTauriRuntime()) {
        try {
          await invoke<boolean>("claude_cancel");
        } catch {
          // Ignore cancel error
        }
      } else if (activeMockAbortController) {
        activeMockAbortController.abort();
        activeMockAbortController = null;
      }
      return;
    }

    if (phase === "executing") {
      if (activePiWaitCancel) {
        activePiWaitCancel();
      }
      await usePiStore.getState().abort();
    }
  },

  clearPlan: () => {
    const { phase } = get();
    if (phase === "planning" || phase === "executing" || phase === "reviewing") {
      return;
    }
    set({
      phase: "idle",
      plan: null,
      planMarkdown: "",
      activeStepId: null,
      error: null,
      statusNote: null,
    });
  },
}));
