import { invoke } from "@tauri-apps/api/core";
import { load as loadStore } from "@tauri-apps/plugin-store";
import { create } from "zustand";
import {
  getMockWorkspaceFileContent,
  upsertMockWorkspaceFile,
} from "../explorer/mockWorkspace";
import { isTauriRuntime } from "../pi/transport";
import {
  ACTIVE_PI_EXECUTOR_ID,
  createUniqueExecutorId,
  DEFAULT_WORKFLOW_EXECUTORS,
  formatModelDescriptor,
  normalizeExecutorList,
  resolveStepExecutor,
} from "../workflow/executors";
import {
  mockAutoCommitStep,
  mockClaudeGeneratePlan,
  mockClaudeReviewStep,
  mockGetStepDiff,
  mockLocalReviewStep,
  mockRunVerifyCommand,
} from "../workflow/mockClaude";
import {
  buildStepExecutionPrompt,
  formatCanonicalReviewRawOutput,
  normalizeClaudePlanPayload,
  parsePlanFromMarkdown,
  serializePlanToMarkdown,
} from "../workflow/planCodec";
import { reconcileWorkspacePlan } from "../workflow/planResume";
import {
  clampMaxRetries,
  DEFAULT_MAX_RETRIES,
  findNextRunnableStep,
  getMaxAttempts,
  shouldAutoRetry,
  summarizePlanProgress,
} from "../workflow/retryPolicy";
import {
  clampLocalTemperature,
  decideStepReviewMode,
  DEFAULT_LOCAL_REVIEWER_ENDPOINT,
  DEFAULT_LOCAL_REVIEWER_MODEL,
  DEFAULT_LOCAL_REVIEWER_TEMPERATURE,
  DEFAULT_REVIEW_POLICY,
  normalizeLocalEndpoint,
  normalizeReviewPolicy,
} from "../workflow/reviewPolicy";
import type {
  ClaudePathInfo,
  ClaudePlanPayload,
  ClaudeReviewPayload,
  MockOutcomeMode,
  PlanStep,
  PlanStepStatus,
  ReviewPolicy,
  StepExecutionRetryContext,
  StepReviewResult,
  StepVerifyResult,
  WorkflowAutoCommitPayload,
  WorkflowExecutorProfile,
  WorkflowPausedState,
  WorkflowPhase,
  WorkflowPlan,
  WorkflowPlanFileReadPayload,
  WorkflowPlanFileWritePayload,
  WorkflowPlanResumeInfo,
  WorkflowReviewLogEntry,
  WorkflowReviewLogReadPayload,
  WorkflowStepDiffPayload,
  WorkflowVerifyPayload,
} from "../workflow/types";
import { useExplorerStore } from "./useExplorerStore";
import { usePiStore } from "./usePiStore";
import { useSessionHistoryStore } from "./useSessionHistoryStore";

const SETTINGS_STORE_FILE = "luther-settings.json";
const MAX_RETRIES_STORAGE_KEY = "luther_workflow_max_retries";
const AUTO_RETRY_STORAGE_KEY = "luther_workflow_auto_retry";
const EXECUTORS_STORAGE_KEY = "luther_workflow_executors";
const DEFAULT_EXECUTOR_STORAGE_KEY = "luther_workflow_default_executor";
const AUTO_COMMIT_STORAGE_KEY = "luther_workflow_auto_commit";
const REVIEW_POLICY_STORAGE_KEY = "luther_workflow_review_policy";
const LOCAL_ENDPOINT_STORAGE_KEY = "luther_workflow_local_endpoint";
const LOCAL_MODEL_STORAGE_KEY = "luther_workflow_local_model";
const LOCAL_TEMP_STORAGE_KEY = "luther_workflow_local_temperature";
const STORE_EXECUTORS_KEY = "workflow_executors";
const STORE_DEFAULT_EXECUTOR_KEY = "workflow_default_executor";
const STORE_AUTO_COMMIT_KEY = "workflow_auto_commit";
const STORE_REVIEW_POLICY_KEY = "workflow_review_policy";
const STORE_LOCAL_ENDPOINT_KEY = "workflow_local_endpoint";
const STORE_LOCAL_MODEL_KEY = "workflow_local_model";
const STORE_LOCAL_TEMP_KEY = "workflow_local_temperature";
const MAX_REVIEW_LOG_ENTRIES = 200;

function mockPlanMdStorageKey(cwd: string): string {
  return `luther_mock_plan_md::${cwd}`;
}

function mockPlanJsonStorageKey(cwd: string): string {
  return `luther_mock_plan_json::${cwd}`;
}

function mockPlanMetaStorageKey(cwd: string): string {
  return `luther_mock_plan_meta::${cwd}`;
}

function mockReviewLogStorageKey(cwd: string): string {
  return `luther_mock_review_log::${cwd}`;
}

function loadInitialMaxRetries(): number {
  try {
    const raw = window.localStorage.getItem(MAX_RETRIES_STORAGE_KEY);
    if (raw === null) return DEFAULT_MAX_RETRIES;
    return clampMaxRetries(Number.parseInt(raw, 10));
  } catch {
    return DEFAULT_MAX_RETRIES;
  }
}

function loadInitialAutoRetry(): boolean {
  try {
    const raw = window.localStorage.getItem(AUTO_RETRY_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== "false";
  } catch {
    return true;
  }
}

function loadInitialExecutors(): WorkflowExecutorProfile[] {
  try {
    const raw = window.localStorage.getItem(EXECUTORS_STORAGE_KEY);
    if (!raw) return DEFAULT_WORKFLOW_EXECUTORS.map((item) => ({ ...item }));
    return normalizeExecutorList(JSON.parse(raw));
  } catch {
    return DEFAULT_WORKFLOW_EXECUTORS.map((item) => ({ ...item }));
  }
}

function loadInitialDefaultExecutorId(executors: WorkflowExecutorProfile[]): string {
  try {
    const raw = window.localStorage.getItem(DEFAULT_EXECUTOR_STORAGE_KEY)?.trim();
    if (raw && executors.some((e) => e.id === raw)) return raw;
  } catch {
    // Fall back below
  }
  return ACTIVE_PI_EXECUTOR_ID;
}

function loadInitialAutoCommit(): boolean {
  try {
    return window.localStorage.getItem(AUTO_COMMIT_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function loadInitialReviewPolicy(): ReviewPolicy {
  try {
    return normalizeReviewPolicy(window.localStorage.getItem(REVIEW_POLICY_STORAGE_KEY));
  } catch {
    return DEFAULT_REVIEW_POLICY;
  }
}

function loadInitialLocalEndpoint(): string {
  try {
    return normalizeLocalEndpoint(window.localStorage.getItem(LOCAL_ENDPOINT_STORAGE_KEY));
  } catch {
    return DEFAULT_LOCAL_REVIEWER_ENDPOINT;
  }
}

function loadInitialLocalModel(): string {
  try {
    const raw = window.localStorage.getItem(LOCAL_MODEL_STORAGE_KEY)?.trim();
    return raw || DEFAULT_LOCAL_REVIEWER_MODEL;
  } catch {
    return DEFAULT_LOCAL_REVIEWER_MODEL;
  }
}

function loadInitialLocalTemperature(): number {
  try {
    const raw = window.localStorage.getItem(LOCAL_TEMP_STORAGE_KEY);
    if (raw === null) return DEFAULT_LOCAL_REVIEWER_TEMPERATURE;
    return clampLocalTemperature(Number.parseFloat(raw));
  } catch {
    return DEFAULT_LOCAL_REVIEWER_TEMPERATURE;
  }
}

async function persistWorkflowSetting(key: string, value: unknown): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const store = await loadStore(SETTINGS_STORE_FILE);
    await store.set(key, value);
    await store.save();
  } catch {
    // Non-fatal; localStorage still holds the setting
  }
}

async function persistReviewLogFile(
  cwd: string,
  entries: WorkflowReviewLogEntry[]
): Promise<void> {
  if (!cwd) return;
  const serialized = JSON.stringify(entries, null, 2);
  if (isTauriRuntime()) {
    try {
      await invoke<string>("workflow_write_review_log", { cwd, logJson: serialized });
    } catch {
      // Non-fatal
    }
  } else {
    try {
      window.localStorage.setItem(mockReviewLogStorageKey(cwd), serialized);
    } catch {
      // Non-fatal
    }
  }
}

function parseReviewLogJson(raw: string | null | undefined): WorkflowReviewLogEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is WorkflowReviewLogEntry => Boolean(item && typeof item === "object" && "stepId" in item))
      .slice(0, MAX_REVIEW_LOG_ENTRIES);
  } catch {
    return [];
  }
}

let tauriSettingsHydrated = false;
let reviewLogSeq = 1;

function nextReviewLogId(): string {
  reviewLogSeq += 1;
  return `rlog-${Date.now()}-${reviewLogSeq}`;
}

export interface RunStepOptions {
  userHint?: string;
  extraAttempts?: number;
  fromRunAll?: boolean;
}

export type RunStepOutcome = "passed" | "paused" | "cancelled" | "error";

export interface ReviewStepOptions {
  attempt?: number;
  retries?: number;
  executorId?: string;
  executorModel?: string;
  verifyResult?: StepVerifyResult;
}

interface WorkflowStoreState {
  cwd: string;
  phase: WorkflowPhase;
  goalInput: string;
  plan: WorkflowPlan | null;
  planMarkdown: string;
  planFilePath: string | null;
  existingPlanDetected: boolean;
  activeStepId: string | null;
  activeAttempt: number;
  activeMaxAttempts: number;
  maxRetries: number;
  autoRetryEnabled: boolean;
  autoCommitEnabled: boolean;
  reviewPolicy: ReviewPolicy;
  localReviewerEndpoint: string;
  localReviewerModel: string;
  localReviewerTemperature: number;
  executors: WorkflowExecutorProfile[];
  defaultExecutorId: string;
  reviewLog: WorkflowReviewLogEntry[];
  runAllActive: boolean;
  pausedState: WorkflowPausedState | null;
  resumedInfo: WorkflowPlanResumeInfo | null;
  claudePathInfo: ClaudePathInfo | null;
  error: string | null;
  statusNote: string | null;
  mockVerifyOutcome: MockOutcomeMode;
  mockReviewOutcome: MockOutcomeMode;
  mockLocalReviewOutcome: MockOutcomeMode;

  syncWorkspace: (cwd: string) => Promise<void>;
  refreshClaudePath: () => Promise<void>;
  setCustomClaudePath: (path: string | null) => Promise<void>;
  setGoalInput: (goal: string) => void;
  setMaxRetries: (maxRetries: number) => void;
  setAutoRetryEnabled: (enabled: boolean) => void;
  setAutoCommitEnabled: (enabled: boolean) => void;
  setReviewPolicy: (policy: ReviewPolicy) => void;
  setLocalReviewerEndpoint: (endpoint: string) => void;
  setLocalReviewerModel: (model: string) => void;
  setLocalReviewerTemperature: (temperature: number) => void;
  resetLocalReviewerConfig: () => void;
  setDefaultExecutorId: (executorId: string) => void;
  addExecutor: (
    input: Omit<WorkflowExecutorProfile, "id" | "builtIn"> & { id?: string }
  ) => WorkflowExecutorProfile;
  updateExecutor: (
    id: string,
    patch: Partial<Omit<WorkflowExecutorProfile, "id" | "builtIn">>
  ) => void;
  removeExecutor: (id: string) => void;
  resetDefaultExecutors: () => void;
  setStepExecutor: (stepId: string, executorId: string | undefined) => Promise<void>;
  setStepCore: (stepId: string, core: boolean | undefined) => Promise<void>;
  clearReviewLog: () => Promise<void>;
  dismissResumedInfo: () => void;
  setMockVerifyOutcome: (outcome: MockOutcomeMode) => void;
  setMockReviewOutcome: (outcome: MockOutcomeMode) => void;
  setMockLocalReviewOutcome: (outcome: MockOutcomeMode) => void;
  clearError: () => void;

  generatePlan: (goalOverride?: string) => Promise<void>;
  loadPlanFromDisk: () => Promise<void>;
  applyEditedMarkdown: (rawMarkdown: string) => Promise<string | null>;
  openPlanInPreview: () => Promise<void>;
  approvePlan: () => Promise<void>;
  unapprovePlan: () => Promise<void>;
  verifyStep: (stepId: string) => Promise<StepVerifyResult | null>;
  runStep: (stepId: string, options?: RunStepOptions) => Promise<RunStepOutcome>;
  runAllSteps: () => Promise<void>;
  reviewStep: (
    stepId: string,
    executionSummary?: string,
    options?: ReviewStepOptions
  ) => Promise<StepReviewResult | null>;
  retryPausedStep: (userHint?: string) => Promise<void>;
  skipPausedStep: () => Promise<void>;
  forcePassPausedStep: () => Promise<void>;
  stopPausedWorkflow: () => void;
  cancelActiveOperation: () => Promise<void>;
  clearPlan: () => void;
}

let activeMockAbortController: AbortController | null = null;
let activePiWaitCancel: (() => void) | null = null;
let workflowCancelRequested = false;
let userClearedWorkspaceCwd: string | null = null;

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

  // Browser Mock mode: sync into virtual mock workspace + localStorage so reload auto-resumes
  upsertMockWorkspaceFile("PLAN.md", markdown, "M");
  try {
    const nowMs = Date.now();
    window.localStorage.setItem(mockPlanMdStorageKey(cwd), markdown);
    window.localStorage.setItem(mockPlanJsonStorageKey(cwd), planJson);
    window.localStorage.setItem(
      mockPlanMetaStorageKey(cwd),
      JSON.stringify({ mdModifiedMs: nowMs, jsonModifiedMs: nowMs })
    );
  } catch {
    // Non-fatal
  }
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

function isBusyPhase(phase: WorkflowPhase): boolean {
  return (
    phase === "planning" ||
    phase === "executing" ||
    phase === "verifying" ||
    phase === "reviewing"
  );
}

function isCancellationError(err: unknown): boolean {
  return /cancelled by user/i.test(formatError(err));
}

const INITIAL_EXECUTORS = loadInitialExecutors();

export const useWorkflowStore = create<WorkflowStoreState>((set, get) => ({
  cwd: "",
  phase: "idle",
  goalInput: "",
  plan: null,
  planMarkdown: "",
  planFilePath: null,
  existingPlanDetected: false,
  activeStepId: null,
  activeAttempt: 0,
  activeMaxAttempts: 0,
  maxRetries: loadInitialMaxRetries(),
  autoRetryEnabled: loadInitialAutoRetry(),
  autoCommitEnabled: loadInitialAutoCommit(),
  reviewPolicy: loadInitialReviewPolicy(),
  localReviewerEndpoint: loadInitialLocalEndpoint(),
  localReviewerModel: loadInitialLocalModel(),
  localReviewerTemperature: loadInitialLocalTemperature(),
  executors: INITIAL_EXECUTORS,
  defaultExecutorId: loadInitialDefaultExecutorId(INITIAL_EXECUTORS),
  reviewLog: [],
  runAllActive: false,
  pausedState: null,
  resumedInfo: null,
  claudePathInfo: null,
  error: null,
  statusNote: null,
  mockVerifyOutcome: "pass",
  mockReviewOutcome: "pass",
  mockLocalReviewOutcome: "pass",

  syncWorkspace: async (cwd: string) => {
    const trimmed = cwd.trim();
    if (!trimmed) return;
    const cwdChanged = get().cwd !== trimmed;

    if (isTauriRuntime() && !tauriSettingsHydrated) {
      tauriSettingsHydrated = true;
      try {
        const store = await loadStore(SETTINGS_STORE_FILE);
        const savedExecutors = await store.get<unknown>(STORE_EXECUTORS_KEY);
        const savedDefaultExec = await store.get<string>(STORE_DEFAULT_EXECUTOR_KEY);
        const savedAutoCommit = await store.get<boolean>(STORE_AUTO_COMMIT_KEY);
        const savedReviewPolicy = await store.get<unknown>(STORE_REVIEW_POLICY_KEY);
        const savedLocalEndpoint = await store.get<string>(STORE_LOCAL_ENDPOINT_KEY);
        const savedLocalModel = await store.get<string>(STORE_LOCAL_MODEL_KEY);
        const savedLocalTemp = await store.get<number>(STORE_LOCAL_TEMP_KEY);

        const nextExecutors = savedExecutors
          ? normalizeExecutorList(savedExecutors)
          : get().executors;
        const nextDefault =
          typeof savedDefaultExec === "string" &&
          nextExecutors.some((e) => e.id === savedDefaultExec)
            ? savedDefaultExec
            : get().defaultExecutorId;
        const nextAutoCommit =
          typeof savedAutoCommit === "boolean" ? savedAutoCommit : get().autoCommitEnabled;
        const nextPolicy = savedReviewPolicy
          ? normalizeReviewPolicy(savedReviewPolicy)
          : get().reviewPolicy;
        const nextLocalEndpoint =
          typeof savedLocalEndpoint === "string" && savedLocalEndpoint.trim()
            ? normalizeLocalEndpoint(savedLocalEndpoint)
            : get().localReviewerEndpoint;
        const nextLocalModel =
          typeof savedLocalModel === "string" && savedLocalModel.trim()
            ? savedLocalModel.trim()
            : get().localReviewerModel;
        const nextLocalTemp =
          typeof savedLocalTemp === "number" && Number.isFinite(savedLocalTemp)
            ? clampLocalTemperature(savedLocalTemp)
            : get().localReviewerTemperature;

        set({
          executors: nextExecutors,
          defaultExecutorId: nextDefault,
          autoCommitEnabled: nextAutoCommit,
          reviewPolicy: nextPolicy,
          localReviewerEndpoint: nextLocalEndpoint,
          localReviewerModel: nextLocalModel,
          localReviewerTemperature: nextLocalTemp,
        });
      } catch {
        // Non-fatal
      }
    }

    if (cwdChanged) {
      userClearedWorkspaceCwd = null;
      workflowCancelRequested = true;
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
        activeAttempt: 0,
        activeMaxAttempts: 0,
        reviewLog: [],
        runAllActive: false,
        pausedState: null,
        resumedInfo: null,
        error: null,
        statusNote: null,
      });
    }

    await get().refreshClaudePath();

    // Load persisted review log & inspect PLAN.md + .pi-plan/plan.json for startup auto-resume
    let planMdContent: string | null = null;
    let planJsonContent: string | null = null;
    let planMdModifiedMs: number | null = null;
    let planJsonModifiedMs: number | null = null;
    let detectedPath = joinWorkspacePath(trimmed, "PLAN.md");
    let hasAnyPlanFile = false;

    if (isTauriRuntime()) {
      try {
        const res = await invoke<WorkflowPlanFileReadPayload>("workflow_read_plan", {
          cwd: trimmed,
        });
        planMdContent = res.content;
        planJsonContent = res.planJsonContent ?? null;
        planMdModifiedMs = res.planMdModifiedMs ?? null;
        planJsonModifiedMs = res.planJsonModifiedMs ?? null;
        detectedPath = res.path || detectedPath;
        hasAnyPlanFile = Boolean(res.exists || res.planJsonExists);
      } catch {
        hasAnyPlanFile = false;
      }
      try {
        const logRes = await invoke<WorkflowReviewLogReadPayload>("workflow_read_review_log", {
          cwd: trimmed,
        });
        if (logRes.exists && logRes.content) {
          set({ reviewLog: parseReviewLogJson(logRes.content) });
        }
      } catch {
        // Non-fatal
      }
    } else {
      const virtualMd = getMockWorkspaceFileContent("PLAN.md");
      let storedMd: string | null = null;
      let storedJson: string | null = null;
      try {
        storedMd = window.localStorage.getItem(mockPlanMdStorageKey(trimmed));
        storedJson = window.localStorage.getItem(mockPlanJsonStorageKey(trimmed));
        const rawMeta = window.localStorage.getItem(mockPlanMetaStorageKey(trimmed));
        if (rawMeta) {
          const parsedMeta = JSON.parse(rawMeta) as {
            mdModifiedMs?: number;
            jsonModifiedMs?: number;
          };
          planMdModifiedMs =
            typeof parsedMeta.mdModifiedMs === "number" ? parsedMeta.mdModifiedMs : null;
          planJsonModifiedMs =
            typeof parsedMeta.jsonModifiedMs === "number" ? parsedMeta.jsonModifiedMs : null;
        }
        const storedLog = window.localStorage.getItem(mockReviewLogStorageKey(trimmed));
        if (storedLog && get().reviewLog.length === 0) {
          set({ reviewLog: parseReviewLogJson(storedLog) });
        }
      } catch {
        // Non-fatal
      }
      planMdContent = virtualMd ?? storedMd;
      planJsonContent = storedJson;
      hasAnyPlanFile = Boolean(
        (planMdContent && planMdContent.trim()) || (planJsonContent && planJsonContent.trim())
      );
    }

    set({
      existingPlanDetected: hasAnyPlanFile,
      planFilePath: hasAnyPlanFile ? detectedPath : null,
    });

    // Auto-restore progress from PLAN.md / .pi-plan/plan.json when no plan is loaded yet
    if (hasAnyPlanFile && !get().plan && userClearedWorkspaceCwd !== trimmed) {
      const reconciled = reconcileWorkspacePlan({
        planMdContent,
        planJsonContent,
        planMdModifiedMs,
        planJsonModifiedMs,
      });

      if (reconciled) {
        const canonicalMd = serializePlanToMarkdown(reconciled.plan);
        let finalPath = detectedPath;

        if (reconciled.needsPersist) {
          try {
            const persisted = await persistPlanFiles(trimmed, reconciled.plan);
            finalPath = persisted.planMdPath;
          } catch {
            // Non-fatal: still display restored plan in memory
          }
        } else if (!isTauriRuntime()) {
          upsertMockWorkspaceFile("PLAN.md", canonicalMd, "M");
          void useExplorerStore.getState().refresh();
        }

        const progress = summarizePlanProgress(reconciled.plan.steps);
        const sourceLabel =
          reconciled.source === "plan_json"
            ? ".pi-plan/plan.json"
            : reconciled.source === "synced"
              ? "PLAN.md + .pi-plan/plan.json"
              : "PLAN.md";
        const interruptedSuffix =
          reconciled.interruptedStepIds.length > 0
            ? ` · reset interrupted ${reconciled.interruptedStepIds.join(", ")}`
            : "";

        set({
          plan: reconciled.plan,
          planMarkdown: canonicalMd,
          planFilePath: finalPath,
          goalInput: reconciled.plan.goal || get().goalInput,
          existingPlanDetected: true,
          phase: derivePhaseFromPlan(reconciled.plan),
          runAllActive: false,
          pausedState: null,
          resumedInfo: {
            source: reconciled.source,
            restoredAt: new Date().toISOString(),
            interruptedStepIds: reconciled.interruptedStepIds,
            ...(reconciled.warning ? { warning: reconciled.warning } : {}),
            nextStepId: reconciled.nextStepId,
          },
          error: null,
          statusNote: `Restored from ${sourceLabel} (${progress.passed}/${progress.total} passed${interruptedSuffix}).`,
        });
      }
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
  setMaxRetries: (maxRetries: number) => {
    const clamped = clampMaxRetries(maxRetries);
    try {
      window.localStorage.setItem(MAX_RETRIES_STORAGE_KEY, String(clamped));
    } catch {
      // Non-fatal
    }
    set({ maxRetries: clamped });
  },
  setAutoRetryEnabled: (enabled: boolean) => {
    try {
      window.localStorage.setItem(AUTO_RETRY_STORAGE_KEY, enabled ? "true" : "false");
    } catch {
      // Non-fatal
    }
    set({ autoRetryEnabled: enabled });
  },
  setAutoCommitEnabled: (enabled: boolean) => {
    try {
      window.localStorage.setItem(AUTO_COMMIT_STORAGE_KEY, enabled ? "true" : "false");
    } catch {
      // Non-fatal
    }
    void persistWorkflowSetting(STORE_AUTO_COMMIT_KEY, enabled);
    set({ autoCommitEnabled: enabled });
  },
  setReviewPolicy: (policy: ReviewPolicy) => {
    const normalized = normalizeReviewPolicy(policy);
    try {
      window.localStorage.setItem(REVIEW_POLICY_STORAGE_KEY, normalized);
    } catch {
      // Non-fatal
    }
    void persistWorkflowSetting(STORE_REVIEW_POLICY_KEY, normalized);
    set({ reviewPolicy: normalized });
  },
  setLocalReviewerEndpoint: (endpoint: string) => {
    const normalized = normalizeLocalEndpoint(endpoint);
    try {
      window.localStorage.setItem(LOCAL_ENDPOINT_STORAGE_KEY, normalized);
    } catch {
      // Non-fatal
    }
    void persistWorkflowSetting(STORE_LOCAL_ENDPOINT_KEY, normalized);
    set({ localReviewerEndpoint: normalized });
  },
  setLocalReviewerModel: (model: string) => {
    const normalized = model.trim() || DEFAULT_LOCAL_REVIEWER_MODEL;
    try {
      window.localStorage.setItem(LOCAL_MODEL_STORAGE_KEY, normalized);
    } catch {
      // Non-fatal
    }
    void persistWorkflowSetting(STORE_LOCAL_MODEL_KEY, normalized);
    set({ localReviewerModel: normalized });
  },
  setLocalReviewerTemperature: (temperature: number) => {
    const clamped = clampLocalTemperature(temperature);
    try {
      window.localStorage.setItem(LOCAL_TEMP_STORAGE_KEY, String(clamped));
    } catch {
      // Non-fatal
    }
    void persistWorkflowSetting(STORE_LOCAL_TEMP_KEY, clamped);
    set({ localReviewerTemperature: clamped });
  },
  resetLocalReviewerConfig: () => {
    try {
      window.localStorage.setItem(LOCAL_ENDPOINT_STORAGE_KEY, DEFAULT_LOCAL_REVIEWER_ENDPOINT);
      window.localStorage.setItem(LOCAL_MODEL_STORAGE_KEY, DEFAULT_LOCAL_REVIEWER_MODEL);
      window.localStorage.setItem(
        LOCAL_TEMP_STORAGE_KEY,
        String(DEFAULT_LOCAL_REVIEWER_TEMPERATURE)
      );
    } catch {
      // Non-fatal
    }
    void persistWorkflowSetting(STORE_LOCAL_ENDPOINT_KEY, DEFAULT_LOCAL_REVIEWER_ENDPOINT);
    void persistWorkflowSetting(STORE_LOCAL_MODEL_KEY, DEFAULT_LOCAL_REVIEWER_MODEL);
    void persistWorkflowSetting(STORE_LOCAL_TEMP_KEY, DEFAULT_LOCAL_REVIEWER_TEMPERATURE);
    set({
      localReviewerEndpoint: DEFAULT_LOCAL_REVIEWER_ENDPOINT,
      localReviewerModel: DEFAULT_LOCAL_REVIEWER_MODEL,
      localReviewerTemperature: DEFAULT_LOCAL_REVIEWER_TEMPERATURE,
    });
  },
  setDefaultExecutorId: (executorId: string) => {
    const valid = get().executors.some((e) => e.id === executorId)
      ? executorId
      : ACTIVE_PI_EXECUTOR_ID;
    try {
      window.localStorage.setItem(DEFAULT_EXECUTOR_STORAGE_KEY, valid);
    } catch {
      // Non-fatal
    }
    void persistWorkflowSetting(STORE_DEFAULT_EXECUTOR_KEY, valid);
    set({ defaultExecutorId: valid });
  },
  addExecutor: (input) => {
    const current = get().executors;
    const label = input.label.trim() || `${input.provider}/${input.modelId}` || "Custom Executor";
    const id =
      input.id && input.id.trim() && !current.some((e) => e.id === input.id?.trim())
        ? input.id.trim()
        : createUniqueExecutorId(label, current);
    const created: WorkflowExecutorProfile = {
      id,
      label,
      provider: input.provider.trim(),
      modelId: input.modelId.trim(),
      ...(input.thinkingLevel ? { thinkingLevel: input.thinkingLevel } : {}),
      ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
    };
    const next = [...current, created];
    try {
      window.localStorage.setItem(EXECUTORS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Non-fatal
    }
    void persistWorkflowSetting(STORE_EXECUTORS_KEY, next);
    set({ executors: next });
    return created;
  },
  updateExecutor: (id, patch) => {
    if (id === ACTIVE_PI_EXECUTOR_ID) return;
    const next = get().executors.map((item) => {
      if (item.id !== id) return item;
      const updated: WorkflowExecutorProfile = {
        ...item,
        ...(patch.label !== undefined ? { label: patch.label.trim() || item.label } : {}),
        ...(patch.provider !== undefined ? { provider: patch.provider.trim() } : {}),
        ...(patch.modelId !== undefined ? { modelId: patch.modelId.trim() } : {}),
        ...(patch.thinkingLevel !== undefined ? { thinkingLevel: patch.thinkingLevel } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes.trim() || undefined } : {}),
      };
      if (!updated.thinkingLevel) delete updated.thinkingLevel;
      if (!updated.notes) delete updated.notes;
      return updated;
    });
    try {
      window.localStorage.setItem(EXECUTORS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Non-fatal
    }
    void persistWorkflowSetting(STORE_EXECUTORS_KEY, next);
    set({ executors: next });
  },
  removeExecutor: (id) => {
    if (id === ACTIVE_PI_EXECUTOR_ID) return;
    const next = get().executors.filter((item) => item.id !== id);
    const nextDefault =
      get().defaultExecutorId === id ? ACTIVE_PI_EXECUTOR_ID : get().defaultExecutorId;
    try {
      window.localStorage.setItem(EXECUTORS_STORAGE_KEY, JSON.stringify(next));
      window.localStorage.setItem(DEFAULT_EXECUTOR_STORAGE_KEY, nextDefault);
    } catch {
      // Non-fatal
    }
    void persistWorkflowSetting(STORE_EXECUTORS_KEY, next);
    void persistWorkflowSetting(STORE_DEFAULT_EXECUTOR_KEY, nextDefault);
    set({ executors: next, defaultExecutorId: nextDefault });
  },
  resetDefaultExecutors: () => {
    const next = DEFAULT_WORKFLOW_EXECUTORS.map((item) => ({ ...item }));
    try {
      window.localStorage.setItem(EXECUTORS_STORAGE_KEY, JSON.stringify(next));
      window.localStorage.setItem(DEFAULT_EXECUTOR_STORAGE_KEY, ACTIVE_PI_EXECUTOR_ID);
    } catch {
      // Non-fatal
    }
    void persistWorkflowSetting(STORE_EXECUTORS_KEY, next);
    void persistWorkflowSetting(STORE_DEFAULT_EXECUTOR_KEY, ACTIVE_PI_EXECUTOR_ID);
    set({ executors: next, defaultExecutorId: ACTIVE_PI_EXECUTOR_ID });
  },
  setStepExecutor: async (stepId: string, executorId: string | undefined) => {
    const { plan, cwd, phase } = get();
    if (!plan || isBusyPhase(phase)) return;
    const activeCwd = cwd || usePiStore.getState().cwd;
    const normalizedExec = executorId?.trim() || undefined;

    const updatedPlan: WorkflowPlan = {
      ...plan,
      updatedAt: new Date().toISOString(),
      steps: plan.steps.map((s) => {
        if (s.id !== stepId) return s;
        const copy: PlanStep = { ...s };
        if (normalizedExec) {
          copy.executor = normalizedExec;
        } else {
          delete copy.executor;
        }
        return copy;
      }),
    };

    try {
      const { markdown, planMdPath } = await persistPlanFiles(activeCwd, updatedPlan);
      set({
        plan: updatedPlan,
        planMarkdown: markdown,
        planFilePath: planMdPath,
        error: null,
      });
    } catch (err) {
      set({ error: `Failed to update step executor: ${formatError(err)}` });
    }
  },
  setStepCore: async (stepId: string, core: boolean | undefined) => {
    const { plan, cwd, phase } = get();
    if (!plan || isBusyPhase(phase)) return;
    const activeCwd = cwd || usePiStore.getState().cwd;

    const updatedPlan: WorkflowPlan = {
      ...plan,
      updatedAt: new Date().toISOString(),
      steps: plan.steps.map((s) => {
        if (s.id !== stepId) return s;
        const copy: PlanStep = { ...s };
        if (typeof core === "boolean") {
          copy.core = core;
        } else {
          delete copy.core;
        }
        return copy;
      }),
    };

    try {
      const { markdown, planMdPath } = await persistPlanFiles(activeCwd, updatedPlan);
      set({
        plan: updatedPlan,
        planMarkdown: markdown,
        planFilePath: planMdPath,
        error: null,
      });
    } catch (err) {
      set({ error: `Failed to update step core flag: ${formatError(err)}` });
    }
  },
  clearReviewLog: async () => {
    const activeCwd = get().cwd || usePiStore.getState().cwd;
    set({ reviewLog: [] });
    await persistReviewLogFile(activeCwd, []);
  },
  dismissResumedInfo: () => set({ resumedInfo: null }),
  setMockVerifyOutcome: (outcome: MockOutcomeMode) => set({ mockVerifyOutcome: outcome }),
  setMockReviewOutcome: (outcome: MockOutcomeMode) => set({ mockReviewOutcome: outcome }),
  setMockLocalReviewOutcome: (outcome: MockOutcomeMode) =>
    set({ mockLocalReviewOutcome: outcome }),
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
    if (isBusyPhase(phase)) {
      return;
    }

    workflowCancelRequested = false;
    userClearedWorkspaceCwd = null;
    set({
      cwd,
      goalInput: goal,
      phase: "planning",
      activeStepId: null,
      activeAttempt: 0,
      activeMaxAttempts: 0,
      runAllActive: false,
      pausedState: null,
      resumedInfo: null,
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

    userClearedWorkspaceCwd = null;

    try {
      let planMdContent: string | null = null;
      let planJsonContent: string | null = null;
      let planMdModifiedMs: number | null = null;
      let planJsonModifiedMs: number | null = null;
      let filePath = joinWorkspacePath(cwd, "PLAN.md");

      if (isTauriRuntime()) {
        const res = await invoke<WorkflowPlanFileReadPayload>("workflow_read_plan", { cwd });
        planMdContent = res.content;
        planJsonContent = res.planJsonContent ?? null;
        planMdModifiedMs = res.planMdModifiedMs ?? null;
        planJsonModifiedMs = res.planJsonModifiedMs ?? null;
        filePath = res.path || filePath;
      } else {
        planMdContent = getMockWorkspaceFileContent("PLAN.md");
        try {
          if (!planMdContent) {
            planMdContent = window.localStorage.getItem(mockPlanMdStorageKey(cwd));
          }
          planJsonContent = window.localStorage.getItem(mockPlanJsonStorageKey(cwd));
          const rawMeta = window.localStorage.getItem(mockPlanMetaStorageKey(cwd));
          if (rawMeta) {
            const parsedMeta = JSON.parse(rawMeta) as {
              mdModifiedMs?: number;
              jsonModifiedMs?: number;
            };
            planMdModifiedMs =
              typeof parsedMeta.mdModifiedMs === "number" ? parsedMeta.mdModifiedMs : null;
            planJsonModifiedMs =
              typeof parsedMeta.jsonModifiedMs === "number" ? parsedMeta.jsonModifiedMs : null;
          }
        } catch {
          // Non-fatal
        }
      }

      const reconciled = reconcileWorkspacePlan({
        planMdContent,
        planJsonContent,
        planMdModifiedMs,
        planJsonModifiedMs,
      });

      if (!reconciled) {
        set({
          existingPlanDetected: false,
          error: "No valid PLAN.md or .pi-plan/plan.json found in current workspace.",
        });
        return;
      }

      const canonical = serializePlanToMarkdown(reconciled.plan);
      if (reconciled.needsPersist) {
        try {
          const persisted = await persistPlanFiles(cwd, reconciled.plan);
          filePath = persisted.planMdPath;
        } catch {
          // Non-fatal
        }
      } else if (!isTauriRuntime()) {
        upsertMockWorkspaceFile("PLAN.md", canonical, "M");
        void useExplorerStore.getState().refresh();
      }

      const sourceLabel =
        reconciled.source === "plan_json"
          ? ".pi-plan/plan.json"
          : reconciled.source === "synced"
            ? "PLAN.md + .pi-plan/plan.json"
            : "PLAN.md";

      set({
        plan: reconciled.plan,
        planMarkdown: canonical,
        planFilePath: filePath,
        goalInput: reconciled.plan.goal || get().goalInput,
        existingPlanDetected: true,
        phase: derivePhaseFromPlan(reconciled.plan),
        runAllActive: false,
        pausedState: null,
        resumedInfo: {
          source: reconciled.source,
          restoredAt: new Date().toISOString(),
          interruptedStepIds: reconciled.interruptedStepIds,
          ...(reconciled.warning ? { warning: reconciled.warning } : {}),
          nextStepId: reconciled.nextStepId,
        },
        error: null,
        statusNote: `Loaded ${sourceLabel} (${reconciled.plan.steps.length} steps).`,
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
        runAllActive: false,
        pausedState: null,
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
        pausedState: null,
        error: null,
        statusNote: "Plan approved. Click RUN ALL or RUN STEP to execute with Pi.",
      });
    } catch (err) {
      set({ error: `Failed to save approved PLAN.md: ${formatError(err)}` });
    }
  },

  unapprovePlan: async () => {
    const { plan, cwd, phase } = get();
    if (!plan || isBusyPhase(phase)) return;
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
        runAllActive: false,
        pausedState: null,
        activeStepId: null,
        activeAttempt: 0,
        activeMaxAttempts: 0,
        error: null,
        statusNote: "Plan returned to draft mode for editing.",
      });
    } catch (err) {
      set({ error: formatError(err) });
    }
  },

  verifyStep: async (stepId: string) => {
    const { plan, phase, cwd } = get();
    if (!plan || isBusyPhase(phase)) return null;

    const targetStep = plan.steps.find((s) => s.id === stepId);
    if (!targetStep || !targetStep.verify?.trim()) {
      set({ error: `Step ${stepId} does not define a verify command.` });
      return null;
    }

    const activeCwd = cwd || usePiStore.getState().cwd;
    const previousStatus = targetStep.status;
    workflowCancelRequested = false;

    const persistStepPatch = async (patch: Partial<PlanStep>): Promise<WorkflowPlan | null> => {
      const latest = get().plan;
      if (!latest) return null;
      const updatedPlan: WorkflowPlan = {
        ...latest,
        updatedAt: new Date().toISOString(),
        steps: latest.steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s)),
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
      await persistStepPatch({ status: "verifying" });
      set({
        phase: "verifying",
        activeStepId: stepId,
        pausedState: null,
        error: null,
        statusNote: `Running verify for ${stepId}: ${targetStep.verify}`,
      });

      let verifyResult: StepVerifyResult;
      if (isTauriRuntime()) {
        const res = await invoke<WorkflowVerifyPayload>("workflow_run_verify", {
          cwd: activeCwd,
          command: targetStep.verify,
        });
        verifyResult = {
          command: res.command,
          passed: res.passed,
          exitCode: res.exitCode,
          output: res.output,
          durationMs: res.durationMs,
          ...(res.timedOut ? { timedOut: true } : {}),
          ...(res.truncated ? { truncated: true } : {}),
          ranAt: new Date().toISOString(),
        };
      } else {
        activeMockAbortController = new AbortController();
        verifyResult = await mockRunVerifyCommand(targetStep, {
          mode: get().mockVerifyOutcome,
          attempt: Math.max(1, (targetStep.attempts ?? 0) + 1),
          signal: activeMockAbortController.signal,
        });
        activeMockAbortController = null;
      }

      const nextStatus: PlanStepStatus = verifyResult.passed
        ? previousStatus === "passed"
          ? "passed"
          : "pending"
        : "failed";
      const updated = await persistStepPatch({
        status: nextStatus,
        verifyResult,
      });

      set({
        phase: updated ? derivePhaseFromPlan(updated) : "approved",
        activeStepId: null,
        error: null,
        statusNote: verifyResult.passed
          ? `${stepId} verification passed (${verifyResult.durationMs}ms).`
          : `${stepId} verification failed (exit ${verifyResult.exitCode ?? "timeout"}).`,
      });
      return verifyResult;
    } catch (err) {
      activeMockAbortController = null;
      const updated = await persistStepPatch({ status: previousStatus });
      const cancelled = workflowCancelRequested || isCancellationError(err);
      set({
        phase: updated ? derivePhaseFromPlan(updated) : "approved",
        activeStepId: null,
        error: cancelled ? null : formatError(err),
        statusNote: cancelled ? `Step ${stepId} verification cancelled.` : null,
      });
      return null;
    }
  },

  runStep: async (stepId: string, options?: RunStepOptions): Promise<RunStepOutcome> => {
    const { plan, phase, cwd, maxRetries, autoRetryEnabled } = get();
    if (!plan || !plan.approved) {
      set({ error: "Approve the plan before executing a step." });
      return "error";
    }
    if (isBusyPhase(phase)) {
      return "error";
    }

    const piState = usePiStore.getState();
    if (piState.isStreaming) {
      set({ error: "Pi Coding Agent is currently busy. Wait for the active turn to finish." });
      return "error";
    }
    if (
      piState.connectionStatus === "not_found" ||
      piState.connectionStatus === "exited" ||
      piState.connectionStatus === "connecting"
    ) {
      set({ error: "Pi Coding Agent is not connected." });
      return "error";
    }

    const initialStep = plan.steps.find((s) => s.id === stepId);
    if (!initialStep) return "error";

    const activeCwd = cwd || piState.cwd;
    const fromRunAll = Boolean(options?.fromRunAll);
    const maxLocalAttempts =
      options?.extraAttempts && options.extraAttempts > 0
        ? Math.floor(options.extraAttempts)
        : getMaxAttempts(maxRetries, autoRetryEnabled);

    workflowCancelRequested = false;

    const appendReviewLog = async (
      entry: Omit<WorkflowReviewLogEntry, "id" | "timestamp">
    ): Promise<void> => {
      const full: WorkflowReviewLogEntry = {
        ...entry,
        id: nextReviewLogId(),
        timestamp: new Date().toISOString(),
      };
      const nextLog = [full, ...get().reviewLog].slice(0, MAX_REVIEW_LOG_ENTRIES);
      set({ reviewLog: nextLog });
      await persistReviewLogFile(activeCwd, nextLog);
    };

    // Resolve and activate this step's configured Executor (model & optional thinking level)
    const resolvedExec = resolveStepExecutor(
      initialStep,
      get().executors,
      get().defaultExecutorId,
      piState.currentModel
    );

    if (resolvedExec.explicitModelSpec) {
      const { provider, modelId } = resolvedExec.explicitModelSpec;
      const curModel = usePiStore.getState().currentModel;
      if (!curModel || curModel.provider !== provider || curModel.id !== modelId) {
        set({
          statusNote: `Switching Pi executor for ${stepId} → ${resolvedExec.profile.label} (${provider}/${modelId})…`,
          error: null,
        });
        const switched = await usePiStore.getState().selectModel(provider, modelId);
        if (!switched) {
          const rpcErr = usePiStore.getState().rpcError;
          set({
            error: `Executor "${resolvedExec.profile.label}" (${provider}/${modelId}) failed to activate in Pi${rpcErr ? `: ${rpcErr}` : ". Check Settings or ~/.pi/agent/models.json."}`,
            statusNote: null,
          });
          return "error";
        }
      }
    }

    if (
      resolvedExec.profile.thinkingLevel &&
      resolvedExec.profile.thinkingLevel !== usePiStore.getState().thinkingLevel
    ) {
      await usePiStore.getState().setThinkingLevel(resolvedExec.profile.thinkingLevel);
    }

    const effectiveExecutorId = resolvedExec.profile.id;
    const effectiveExecutorModel = resolvedExec.explicitModelSpec
      ? `${resolvedExec.explicitModelSpec.provider}/${resolvedExec.explicitModelSpec.modelId}`
      : formatModelDescriptor(usePiStore.getState().currentModel);

    const persistStepPatch = async (patch: Partial<PlanStep>): Promise<WorkflowPlan | null> => {
      const latest = get().plan;
      if (!latest) return null;
      const updatedPlan: WorkflowPlan = {
        ...latest,
        updatedAt: new Date().toISOString(),
        steps: latest.steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s)),
      };
      const { markdown, planMdPath } = await persistPlanFiles(activeCwd, updatedPlan);
      set({
        plan: updatedPlan,
        planMarkdown: markdown,
        planFilePath: planMdPath,
      });
      return updatedPlan;
    };

    const runAllPrefix = (): string => {
      if (!fromRunAll) return "";
      const cur = get().plan;
      if (!cur) return "[Run All] ";
      const idx = cur.steps.findIndex((s) => s.id === stepId);
      return `[Run All · ${idx + 1}/${cur.steps.length}] `;
    };

    let lastVerifyFailure: StepVerifyResult | undefined =
      initialStep.verifyResult && !initialStep.verifyResult.passed
        ? initialStep.verifyResult
        : undefined;
    let lastReviewFailure: StepReviewResult | undefined =
      initialStep.review && initialStep.review.verdict === "FAIL"
        ? initialStep.review
        : undefined;

    const pauseForDecision = (
      reason: WorkflowPausedState["reason"],
      attemptsUsed: number,
      message: string
    ): RunStepOutcome => {
      const pausedState: WorkflowPausedState = {
        stepId,
        reason,
        attemptsUsed,
        maxAttempts: maxLocalAttempts,
        runAllActive: fromRunAll,
        message,
      };
      set({
        phase: "paused",
        activeStepId: stepId,
        activeAttempt: attemptsUsed,
        activeMaxAttempts: maxLocalAttempts,
        runAllActive: false,
        pausedState,
        error: null,
        statusNote: `${runAllPrefix()}${message}`,
      });
      return "paused";
    };

    try {
      // Focus Chat tab so the user can watch Pi execute live
      useExplorerStore.getState().setActiveCenterTab("chat");
      useSessionHistoryStore.getState().clearPreview();
      set({ pausedState: null, resumedInfo: null, error: null });

      const runAutoCommitAfterPass = async (totalAttempts: number): Promise<string> => {
        if (!get().autoCommitEnabled) return "";
        set({
          statusNote: `${runAllPrefix()}${stepId} passed. Running auto-commit…`,
        });
        try {
          const latestPlanForCommit = get().plan;
          const latestStepForCommit = latestPlanForCommit?.steps.find((s) => s.id === stepId);
          let commitPayload: WorkflowAutoCommitPayload;
          if (isTauriRuntime()) {
            commitPayload = await invoke<WorkflowAutoCommitPayload>(
              "workflow_auto_commit_step",
              {
                cwd: activeCwd,
                stepId,
                stepTitle: latestStepForCommit?.title ?? initialStep.title,
                planTitle: latestPlanForCommit?.title ?? plan.title,
              }
            );
          } else {
            activeMockAbortController = new AbortController();
            commitPayload = await mockAutoCommitStep(
              latestStepForCommit ?? initialStep,
              latestPlanForCommit?.title ?? plan.title,
              activeMockAbortController.signal
            );
            activeMockAbortController = null;
          }

          if (commitPayload.committed && commitPayload.commitHash) {
            await persistStepPatch({ commitHash: commitPayload.commitHash });
            void useExplorerStore.getState().refresh();
            await appendReviewLog({
              stepId,
              stepTitle: latestStepForCommit?.title ?? initialStep.title,
              event: "auto_commit",
              executorId: effectiveExecutorId,
              executorModel: effectiveExecutorModel,
              reviewer: "git",
              attempt: totalAttempts,
              retries: Math.max(0, totalAttempts - 1),
              summary: `${commitPayload.message} (${commitPayload.filesChanged} file${commitPayload.filesChanged === 1 ? "" : "s"})`,
              commitHash: commitPayload.commitHash,
            });
            return ` · committed ${commitPayload.commitHash}`;
          }
          if (commitPayload.skippedReason) {
            return ` · auto-commit skipped (${commitPayload.skippedReason})`;
          }
        } catch (commitErr) {
          activeMockAbortController = null;
          set({
            error: `Step ${stepId} passed, but auto-commit failed: ${formatError(commitErr)}`,
          });
        }
        return "";
      };

      for (let attempt = 1; attempt <= maxLocalAttempts; attempt += 1) {
        if (workflowCancelRequested) {
          const cur = get().plan;
          set({
            phase: cur ? derivePhaseFromPlan(cur) : "approved",
            activeStepId: null,
            activeAttempt: 0,
            activeMaxAttempts: 0,
            runAllActive: false,
            statusNote: `Step ${stepId} cancelled.`,
          });
          return "cancelled";
        }

        const latestPlanBeforeAttempt = get().plan;
        const latestStepBeforeAttempt = latestPlanBeforeAttempt?.steps.find((s) => s.id === stepId);
        if (!latestPlanBeforeAttempt || !latestStepBeforeAttempt) {
          return "error";
        }

        const nextTotalAttempts = (latestStepBeforeAttempt.attempts ?? 0) + 1;
        const mockAttemptNumber = options?.extraAttempts ? nextTotalAttempts : attempt;
        await persistStepPatch({
          status: "in_progress",
          attempts: nextTotalAttempts,
        });

        set({
          phase: "executing",
          activeStepId: stepId,
          activeAttempt: attempt,
          activeMaxAttempts: maxLocalAttempts,
          error: null,
          statusNote:
            attempt > 1
              ? `${runAllPrefix()}Auto-retrying ${stepId} in Pi (attempt ${attempt}/${maxLocalAttempts})…`
              : `${runAllPrefix()}Executing ${stepId} with Pi (attempt ${attempt}/${maxLocalAttempts})…`,
        });

        const retryContext: StepExecutionRetryContext = {
          attempt,
          maxAttempts: maxLocalAttempts,
          ...(attempt === 1 && options?.userHint?.trim() ? { userHint: options.userHint.trim() } : {}),
          ...(lastVerifyFailure ? { verifyFailure: lastVerifyFailure } : {}),
          ...(lastReviewFailure ? { reviewFailure: lastReviewFailure } : {}),
        };

        const baselineSeq = usePiStore.getState().agentSettledSeq;
        const stepPrompt = buildStepExecutionPrompt(
          latestPlanBeforeAttempt,
          latestStepBeforeAttempt,
          retryContext
        );

        const waitPromise = waitForPiRunSettlement(baselineSeq);
        await usePiStore.getState().sendPrompt(stepPrompt, []);
        const settled = await waitPromise;

        if (
          workflowCancelRequested ||
          settled.outcome === "aborted" ||
          settled.outcome === "cancelled"
        ) {
          const revertedStatus: PlanStepStatus =
            lastReviewFailure || lastVerifyFailure ? "failed" : "pending";
          const updated = await persistStepPatch({ status: revertedStatus });
          set({
            phase: updated ? derivePhaseFromPlan(updated) : "approved",
            activeStepId: null,
            activeAttempt: 0,
            activeMaxAttempts: 0,
            runAllActive: false,
            pausedState: null,
            statusNote: `Step ${stepId} execution aborted.`,
          });
          return "cancelled";
        }

        if (settled.outcome === "exited") {
          await persistStepPatch({ status: "failed" });
          return pauseForDecision(
            "pi_exited",
            attempt,
            `Pi process exited before finishing ${stepId}. Restart Pi or choose an action below.`
          );
        }

        const executionSummary = extractLatestAssistantSummary();
        const stepAfterPi = get().plan?.steps.find((s) => s.id === stepId);
        if (!stepAfterPi) return "error";

        // Phase 2: Optional Verify command
        let currentVerifyResult: StepVerifyResult | undefined;
        if (stepAfterPi.verify && stepAfterPi.verify.trim()) {
          await persistStepPatch({ status: "verifying" });
          set({
            phase: "verifying",
            activeStepId: stepId,
            activeAttempt: attempt,
            activeMaxAttempts: maxLocalAttempts,
            statusNote: `${runAllPrefix()}Running verify for ${stepId} (attempt ${attempt}/${maxLocalAttempts}): ${stepAfterPi.verify}`,
          });

          try {
            if (isTauriRuntime()) {
              const res = await invoke<WorkflowVerifyPayload>("workflow_run_verify", {
                cwd: activeCwd,
                command: stepAfterPi.verify,
              });
              currentVerifyResult = {
                command: res.command,
                passed: res.passed,
                exitCode: res.exitCode,
                output: res.output,
                durationMs: res.durationMs,
                ...(res.timedOut ? { timedOut: true } : {}),
                ...(res.truncated ? { truncated: true } : {}),
                ranAt: new Date().toISOString(),
              };
            } else {
              activeMockAbortController = new AbortController();
              currentVerifyResult = await mockRunVerifyCommand(stepAfterPi, {
                mode: get().mockVerifyOutcome,
                attempt: mockAttemptNumber,
                signal: activeMockAbortController.signal,
              });
              activeMockAbortController = null;
            }
          } catch (verifyErr) {
            activeMockAbortController = null;
            const cancelled = workflowCancelRequested || isCancellationError(verifyErr);
            const updated = await persistStepPatch({ status: cancelled ? "pending" : "failed" });
            set({
              phase: updated ? derivePhaseFromPlan(updated) : "approved",
              activeStepId: null,
              activeAttempt: 0,
              activeMaxAttempts: 0,
              runAllActive: false,
              pausedState: null,
              error: cancelled ? null : formatError(verifyErr),
              statusNote: cancelled ? `Step ${stepId} verification cancelled.` : null,
            });
            return cancelled ? "cancelled" : "error";
          }

          if (!currentVerifyResult.passed) {
            await persistStepPatch({
              status: "failed",
              verifyResult: currentVerifyResult,
              review: undefined,
            });
            lastVerifyFailure = currentVerifyResult;
            lastReviewFailure = undefined;

            const exitLabel = currentVerifyResult.timedOut
              ? "timed out"
              : `exit ${currentVerifyResult.exitCode ?? "error"}`;

            await appendReviewLog({
              stepId,
              stepTitle: stepAfterPi.title,
              event: "verify_fail",
              executorId: effectiveExecutorId,
              executorModel: effectiveExecutorModel,
              reviewer: "verify",
              attempt: nextTotalAttempts,
              retries: Math.max(0, nextTotalAttempts - 1),
              summary: `Verify \`${currentVerifyResult.command}\` failed (${exitLabel}).`,
            });

            if (shouldAutoRetry(attempt, maxLocalAttempts, autoRetryEnabled) && !workflowCancelRequested) {
              set({
                statusNote: `${runAllPrefix()}${stepId} verify failed (${exitLabel}). Returning error log to Pi (${attempt + 1}/${maxLocalAttempts})…`,
              });
              continue;
            }

            return pauseForDecision(
              "verify_failed",
              attempt,
              `${stepId} verification failed (${exitLabel}) after ${attempt}/${maxLocalAttempts} attempt(s). Choose how to proceed.`
            );
          }

          // Verify passed — persist result before moving to Claude review
          await persistStepPatch({
            verifyResult: currentVerifyResult,
          });
          lastVerifyFailure = undefined;
        }

        // Phase 3: Review Policy Gate (every / core-only / local-first)
        const latestPlanForPolicy = get().plan;
        const stepIndexForPolicy = latestPlanForPolicy
          ? latestPlanForPolicy.steps.findIndex((s) => s.id === stepId)
          : 0;
        const totalStepsForPolicy = latestPlanForPolicy?.steps.length ?? 1;
        const reviewDecision = decideStepReviewMode(
          get().reviewPolicy,
          stepAfterPi,
          Math.max(0, stepIndexForPolicy),
          totalStepsForPolicy
        );

        // Policy branch A: core-only skips review on non-core steps
        if (reviewDecision.mode === "skip") {
          const updatedAfterSkip = await persistStepPatch({ status: "passed" });
          await appendReviewLog({
            stepId,
            stepTitle: stepAfterPi.title,
            event: "review_skipped",
            executorId: effectiveExecutorId,
            executorModel: effectiveExecutorModel,
            reviewer: "policy:core-only",
            attempt: nextTotalAttempts,
            retries: Math.max(0, nextTotalAttempts - 1),
            verdict: "PASS",
            summary: reviewDecision.reason,
          });
          const commitSuffix = await runAutoCommitAfterPass(nextTotalAttempts);
          const finalPlanAfterSkip = get().plan ?? updatedAfterSkip;
          set({
            phase: finalPlanAfterSkip ? derivePhaseFromPlan(finalPlanAfterSkip) : "approved",
            activeStepId: null,
            activeAttempt: 0,
            activeMaxAttempts: 0,
            pausedState: null,
            statusNote: `${runAllPrefix()}${stepId} passed${currentVerifyResult ? " verify" : ""} (review skipped · core-only${commitSuffix}).`,
          });
          return "passed";
        }

        // Policy branch B: local-first screens with LM Studio CODE_PROMPT before escalating to Claude
        if (reviewDecision.mode === "local-first") {
          const localEndpoint = get().localReviewerEndpoint;
          const localModel = get().localReviewerModel;
          const localTemp = get().localReviewerTemperature;

          await persistStepPatch({ status: "awaiting_review" });
          set({
            phase: "reviewing",
            activeStepId: stepId,
            error: null,
            statusNote: `${runAllPrefix()}Running local LM Studio review (${localModel}) on ${stepId}…`,
          });

          let diffPayloadForLocal: WorkflowStepDiffPayload;
          if (isTauriRuntime()) {
            diffPayloadForLocal = await invoke<WorkflowStepDiffPayload>("workflow_get_step_diff", {
              cwd: activeCwd,
            });
          } else {
            diffPayloadForLocal = mockGetStepDiff(stepAfterPi);
          }

          let localResult: StepReviewResult | null = null;
          let localErrorMsg: string | null = null;

          try {
            if (isTauriRuntime()) {
              const res = await invoke<ClaudeReviewPayload>("workflow_local_review_step", {
                request: {
                  endpoint: localEndpoint,
                  model: localModel,
                  temperature: localTemp,
                  cwd: activeCwd,
                  planTitle: plan.title,
                  planGoal: plan.goal,
                  stepId: stepAfterPi.id,
                  stepTitle: stepAfterPi.title,
                  stepDescription: stepAfterPi.description,
                  stepFiles: stepAfterPi.files,
                  stepAcceptance: stepAfterPi.acceptance,
                  executionSummary,
                  diffText: diffPayloadForLocal.diffText,
                  diffStat: diffPayloadForLocal.diffStat,
                  ...(currentVerifyResult
                    ? {
                        verifyCommand: currentVerifyResult.command,
                        verifyPassed: currentVerifyResult.passed,
                        verifyOutput: currentVerifyResult.output,
                      }
                    : {}),
                },
              });
              localResult = {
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
                reviewer: res.reviewer || `lmstudio:${localModel}`,
                reviewedAt: new Date().toISOString(),
                executorId: effectiveExecutorId,
                executorModel: effectiveExecutorModel,
                attempt: nextTotalAttempts,
                retries: Math.max(0, nextTotalAttempts - 1),
                ...(diffPayloadForLocal.diffStat ? { diffStat: diffPayloadForLocal.diffStat } : {}),
              };
            } else {
              activeMockAbortController = new AbortController();
              const mockLocal = await mockLocalReviewStep(stepAfterPi, {
                model: localModel,
                outcome: get().mockLocalReviewOutcome,
                attempt: mockAttemptNumber,
                diffStat: diffPayloadForLocal.diffStat,
                signal: activeMockAbortController.signal,
              });
              activeMockAbortController = null;
              localResult = {
                ...mockLocal,
                executorId: effectiveExecutorId,
                executorModel: effectiveExecutorModel,
                attempt: nextTotalAttempts,
                retries: Math.max(0, nextTotalAttempts - 1),
              };
            }
          } catch (localErr) {
            activeMockAbortController = null;
            if (workflowCancelRequested || isCancellationError(localErr)) {
              const cur = get().plan;
              set({
                phase: cur ? derivePhaseFromPlan(cur) : "approved",
                activeStepId: null,
                activeAttempt: 0,
                activeMaxAttempts: 0,
                runAllActive: false,
                pausedState: null,
                statusNote: `Step ${stepId} local review cancelled.`,
              });
              return "cancelled";
            }
            localErrorMsg = formatError(localErr);
          }

          if (localResult && localResult.verdict === "PASS") {
            const updatedAfterLocal = await persistStepPatch({
              status: "passed",
              review: localResult,
            });
            await appendReviewLog({
              stepId,
              stepTitle: stepAfterPi.title,
              event: "review_pass",
              executorId: effectiveExecutorId,
              executorModel: effectiveExecutorModel,
              reviewer: localResult.reviewer,
              attempt: nextTotalAttempts,
              retries: Math.max(0, nextTotalAttempts - 1),
              verdict: "PASS",
              summary: localResult.summary,
            });
            const commitSuffix = await runAutoCommitAfterPass(nextTotalAttempts);
            const finalPlanAfterLocal = get().plan ?? updatedAfterLocal;
            set({
              phase: finalPlanAfterLocal ? derivePhaseFromPlan(finalPlanAfterLocal) : "approved",
              activeStepId: null,
              activeAttempt: 0,
              activeMaxAttempts: 0,
              pausedState: null,
              statusNote: `${runAllPrefix()}${stepId} passed${currentVerifyResult ? " verify &" : ""} local review (${localResult.reviewer}${commitSuffix}).`,
            });
            return "passed";
          }

          // Local review returned FAIL or failed to connect -> log escalation and run Claude review
          const escalationSummary = localResult
            ? `Local review (${localResult.reviewer}) returned FAIL — escalating to Claude: ${localResult.summary}`
            : `Local reviewer unavailable (${localErrorMsg ?? "connection failed"}) — falling back to Claude review.`;
          await appendReviewLog({
            stepId,
            stepTitle: stepAfterPi.title,
            event: "local_escalate",
            executorId: effectiveExecutorId,
            executorModel: effectiveExecutorModel,
            reviewer: localResult?.reviewer ?? `lmstudio:${localModel}`,
            attempt: nextTotalAttempts,
            retries: Math.max(0, nextTotalAttempts - 1),
            ...(localResult ? { verdict: localResult.verdict } : {}),
            summary: escalationSummary,
          });
          set({
            statusNote: `${runAllPrefix()}${localResult ? `Local review flagged ${stepId}` : `Local reviewer unreachable`} — escalating to Claude review…`,
          });
        } else {
          // Policy branch C: direct Claude code review
          await persistStepPatch({ status: "awaiting_review" });
          set({
            statusNote: `${runAllPrefix()}Pi finished ${stepId}${currentVerifyResult ? " & verify passed" : ""}. Starting Claude review…`,
          });
        }

        const reviewResult = await get().reviewStep(stepId, executionSummary, {
          attempt: mockAttemptNumber,
          retries: Math.max(0, nextTotalAttempts - 1),
          executorId: effectiveExecutorId,
          executorModel: effectiveExecutorModel,
          verifyResult: currentVerifyResult,
        });

        if (workflowCancelRequested || !reviewResult) {
          const cur = get().plan;
          set({
            phase: cur ? derivePhaseFromPlan(cur) : "approved",
            activeStepId: null,
            activeAttempt: 0,
            activeMaxAttempts: 0,
            runAllActive: false,
            pausedState: null,
          });
          return workflowCancelRequested ? "cancelled" : "error";
        }

        if (reviewResult.verdict === "PASS") {
          const commitSuffix = await runAutoCommitAfterPass(nextTotalAttempts);

          set({
            activeStepId: null,
            activeAttempt: 0,
            activeMaxAttempts: 0,
            pausedState: null,
            statusNote: `${runAllPrefix()}${stepId} passed${currentVerifyResult ? " verify &" : ""} Claude review (${effectiveExecutorModel}${commitSuffix}).`,
          });
          return "passed";
        }

        // Review returned FAIL
        lastReviewFailure = reviewResult;
        lastVerifyFailure = undefined;

        if (shouldAutoRetry(attempt, maxLocalAttempts, autoRetryEnabled) && !workflowCancelRequested) {
          set({
            statusNote: `${runAllPrefix()}${stepId} failed Claude review. Returning review fixes to Pi (${attempt + 1}/${maxLocalAttempts})…`,
          });
          continue;
        }

        return pauseForDecision(
          "review_failed",
          attempt,
          `${stepId} failed Claude review after ${attempt}/${maxLocalAttempts} attempt(s). Choose how to proceed.`
        );
      }

      return "paused";
    } catch (err) {
      activeMockAbortController = null;
      const curPlan = get().plan;
      set({
        phase: curPlan ? derivePhaseFromPlan(curPlan) : "idle",
        activeStepId: null,
        activeAttempt: 0,
        activeMaxAttempts: 0,
        runAllActive: false,
        pausedState: null,
        error: formatError(err),
        statusNote: null,
      });
      return "error";
    }
  },

  runAllSteps: async () => {
    const { plan, phase } = get();
    if (!plan || !plan.approved) {
      set({ error: "Approve the plan before running all steps." });
      return;
    }
    if (isBusyPhase(phase)) {
      return;
    }

    const firstRunnable = findNextRunnableStep(plan.steps);
    if (!firstRunnable) {
      const summary = summarizePlanProgress(plan.steps);
      set({
        phase: derivePhaseFromPlan(plan),
        runAllActive: false,
        pausedState: null,
        statusNote: `All ${summary.total} steps already complete (${summary.passed} passed, ${summary.skipped} skipped).`,
      });
      return;
    }

    workflowCancelRequested = false;
    set({
      runAllActive: true,
      pausedState: null,
      error: null,
    });

    while (!workflowCancelRequested) {
      const latestPlan = get().plan;
      if (!latestPlan || !latestPlan.approved) {
        set({ runAllActive: false });
        return;
      }

      const nextStep = findNextRunnableStep(latestPlan.steps);
      if (!nextStep) {
        const summary = summarizePlanProgress(latestPlan.steps);
        set({
          runAllActive: false,
          activeStepId: null,
          activeAttempt: 0,
          activeMaxAttempts: 0,
          pausedState: null,
          phase: derivePhaseFromPlan(latestPlan),
          statusNote: `Run All completed: ${summary.passed} passed${summary.skipped > 0 ? `, ${summary.skipped} skipped` : ""} of ${summary.total} steps.`,
        });
        return;
      }

      const outcome = await get().runStep(nextStep.id, { fromRunAll: true });
      if (outcome !== "passed") {
        // If paused, pausedState.runAllActive preserves continuation intent for Decision Bar buttons
        set({ runAllActive: false });
        return;
      }
    }

    set({ runAllActive: false });
  },

  reviewStep: async (
    stepId: string,
    executionSummary?: string,
    options?: ReviewStepOptions
  ): Promise<StepReviewResult | null> => {
    const { plan, cwd } = get();
    if (!plan) return null;

    const targetStep: PlanStep | undefined = plan.steps.find((s) => s.id === stepId);
    if (!targetStep) return null;

    const activeCwd = cwd || usePiStore.getState().cwd;
    const verifyInfo = options?.verifyResult ?? targetStep.verifyResult;
    const resolvedExec = resolveStepExecutor(
      targetStep,
      get().executors,
      get().defaultExecutorId,
      usePiStore.getState().currentModel
    );
    const executorId = options?.executorId ?? resolvedExec.profile.id;
    const executorModel =
      options?.executorModel ??
      (resolvedExec.explicitModelSpec
        ? `${resolvedExec.explicitModelSpec.provider}/${resolvedExec.explicitModelSpec.modelId}`
        : formatModelDescriptor(usePiStore.getState().currentModel));
    const attemptCount = Math.max(1, targetStep.attempts ?? options?.attempt ?? 1);
    const retriesCount =
      options?.retries !== undefined ? Math.max(0, options.retries) : Math.max(0, attemptCount - 1);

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
            ...(verifyInfo
              ? {
                  verifyCommand: verifyInfo.command,
                  verifyPassed: verifyInfo.passed,
                  verifyOutput: verifyInfo.output,
                }
              : {}),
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
          executorId,
          executorModel,
          attempt: attemptCount,
          retries: retriesCount,
          ...(diffPayload.diffStat ? { diffStat: diffPayload.diffStat } : {}),
        };
      } else {
        activeMockAbortController = new AbortController();
        const mockReview = await mockClaudeReviewStep(targetStep, {
          outcome: get().mockReviewOutcome,
          attempt: options?.attempt ?? 1,
          diffStat: diffPayload.diffStat,
          signal: activeMockAbortController.signal,
        });
        activeMockAbortController = null;
        reviewResult = {
          ...mockReview,
          executorId,
          executorModel,
          attempt: attemptCount,
          retries: retriesCount,
        };
      }

      const latestPlan = get().plan;
      if (!latestPlan) return null;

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

      const logEntry: WorkflowReviewLogEntry = {
        id: nextReviewLogId(),
        timestamp: reviewResult.reviewedAt,
        stepId: targetStep.id,
        stepTitle: targetStep.title,
        event: reviewResult.verdict === "PASS" ? "review_pass" : "review_fail",
        executorId,
        executorModel,
        reviewer: reviewResult.reviewer,
        attempt: attemptCount,
        retries: retriesCount,
        verdict: reviewResult.verdict,
        summary: reviewResult.summary,
      };
      const nextLog = [logEntry, ...get().reviewLog].slice(0, MAX_REVIEW_LOG_ENTRIES);
      await persistReviewLogFile(activeCwd, nextLog);

      set({
        plan: updatedPlan,
        planMarkdown: markdown,
        planFilePath: planMdPath,
        reviewLog: nextLog,
        phase: nextPhase,
        activeStepId: null,
        error: null,
        statusNote:
          reviewResult.verdict === "PASS"
            ? `${stepId} passed Claude review (VERDICT: PASS).`
            : `${stepId} failed Claude review (VERDICT: FAIL). Review issues and re-run.`,
      });
      return reviewResult;
    } catch (err) {
      activeMockAbortController = null;
      const curPlan = get().plan;
      const cancelled = workflowCancelRequested || isCancellationError(err);
      set({
        phase: curPlan ? derivePhaseFromPlan(curPlan) : "idle",
        activeStepId: null,
        error: cancelled ? null : formatError(err),
        statusNote: cancelled ? `Step ${stepId} review cancelled.` : null,
      });
      return null;
    }
  },

  retryPausedStep: async (userHint?: string) => {
    const paused = get().pausedState;
    if (!paused) return;
    set({ pausedState: null, error: null });

    const outcome = await get().runStep(paused.stepId, {
      userHint,
      extraAttempts: 1,
      fromRunAll: paused.runAllActive,
    });

    if (outcome === "passed" && paused.runAllActive) {
      await get().runAllSteps();
    }
  },

  skipPausedStep: async () => {
    const { plan, pausedState, cwd } = get();
    if (!plan || !pausedState) return;

    const activeCwd = cwd || usePiStore.getState().cwd;
    const shouldResumeRunAll = pausedState.runAllActive;
    const stepId = pausedState.stepId;

    const updatedPlan: WorkflowPlan = {
      ...plan,
      updatedAt: new Date().toISOString(),
      steps: plan.steps.map((s) => (s.id === stepId ? { ...s, status: "skipped" } : s)),
    };

    try {
      const targetStep = plan.steps.find((s) => s.id === stepId);
      const resolvedExec = resolveStepExecutor(
        targetStep ?? {},
        get().executors,
        get().defaultExecutorId,
        usePiStore.getState().currentModel
      );
      const attempts = Math.max(1, targetStep?.attempts ?? pausedState.attemptsUsed);
      const logEntry: WorkflowReviewLogEntry = {
        id: nextReviewLogId(),
        timestamp: new Date().toISOString(),
        stepId,
        stepTitle: targetStep?.title ?? stepId,
        event: "skipped",
        executorId: resolvedExec.profile.id,
        executorModel: resolvedExec.displayModel,
        reviewer: "user",
        attempt: attempts,
        retries: Math.max(0, attempts - 1),
        summary: `Skipped step ${stepId} after ${pausedState.attemptsUsed}/${pausedState.maxAttempts} attempts.`,
      };
      const nextLog = [logEntry, ...get().reviewLog].slice(0, MAX_REVIEW_LOG_ENTRIES);
      await persistReviewLogFile(activeCwd, nextLog);

      const { markdown, planMdPath } = await persistPlanFiles(activeCwd, updatedPlan);
      set({
        plan: updatedPlan,
        planMarkdown: markdown,
        planFilePath: planMdPath,
        reviewLog: nextLog,
        phase: derivePhaseFromPlan(updatedPlan),
        pausedState: null,
        activeStepId: null,
        activeAttempt: 0,
        activeMaxAttempts: 0,
        error: null,
        statusNote: `Skipped step ${stepId}.${shouldResumeRunAll ? " Continuing Run All…" : ""}`,
      });

      if (shouldResumeRunAll) {
        await get().runAllSteps();
      }
    } catch (err) {
      set({ error: formatError(err) });
    }
  },

  forcePassPausedStep: async () => {
    const { plan, pausedState, cwd } = get();
    if (!plan || !pausedState) return;

    const activeCwd = cwd || usePiStore.getState().cwd;
    const shouldResumeRunAll = pausedState.runAllActive;
    const stepId = pausedState.stepId;

    const updatedPlan: WorkflowPlan = {
      ...plan,
      updatedAt: new Date().toISOString(),
      steps: plan.steps.map((s) => (s.id === stepId ? { ...s, status: "passed" } : s)),
    };

    try {
      const targetStep = plan.steps.find((s) => s.id === stepId);
      const resolvedExec = resolveStepExecutor(
        targetStep ?? {},
        get().executors,
        get().defaultExecutorId,
        usePiStore.getState().currentModel
      );
      const attempts = Math.max(1, targetStep?.attempts ?? pausedState.attemptsUsed);
      const logEntry: WorkflowReviewLogEntry = {
        id: nextReviewLogId(),
        timestamp: new Date().toISOString(),
        stepId,
        stepTitle: targetStep?.title ?? stepId,
        event: "manual_override",
        executorId: resolvedExec.profile.id,
        executorModel: resolvedExec.displayModel,
        reviewer: "user",
        attempt: attempts,
        retries: Math.max(0, attempts - 1),
        verdict: "PASS",
        summary: `Manually marked step ${stepId} as passed.`,
      };
      const nextLog = [logEntry, ...get().reviewLog].slice(0, MAX_REVIEW_LOG_ENTRIES);
      await persistReviewLogFile(activeCwd, nextLog);

      const { markdown, planMdPath } = await persistPlanFiles(activeCwd, updatedPlan);
      set({
        plan: updatedPlan,
        planMarkdown: markdown,
        planFilePath: planMdPath,
        reviewLog: nextLog,
        phase: derivePhaseFromPlan(updatedPlan),
        pausedState: null,
        activeStepId: null,
        activeAttempt: 0,
        activeMaxAttempts: 0,
        error: null,
        statusNote: `Marked step ${stepId} as passed (manual override).${shouldResumeRunAll ? " Continuing Run All…" : ""}`,
      });

      if (shouldResumeRunAll) {
        await get().runAllSteps();
      }
    } catch (err) {
      set({ error: formatError(err) });
    }
  },

  stopPausedWorkflow: () => {
    const { plan } = get();
    set({
      phase: plan ? derivePhaseFromPlan(plan) : "idle",
      pausedState: null,
      runAllActive: false,
      activeStepId: null,
      activeAttempt: 0,
      activeMaxAttempts: 0,
      statusNote: "Paused workflow stopped. Inspect or edit files before re-running.",
    });
  },

  cancelActiveOperation: async () => {
    const { phase } = get();
    workflowCancelRequested = true;
    set({ runAllActive: false });

    if (phase === "verifying") {
      if (isTauriRuntime()) {
        try {
          await invoke<boolean>("workflow_cancel_verify");
        } catch {
          // Ignore cancel error
        }
      } else if (activeMockAbortController) {
        activeMockAbortController.abort();
        activeMockAbortController = null;
      }
      return;
    }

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
    const { phase, cwd } = get();
    if (isBusyPhase(phase)) {
      return;
    }
    userClearedWorkspaceCwd = cwd || usePiStore.getState().cwd || null;
    set({
      phase: "idle",
      plan: null,
      planMarkdown: "",
      activeStepId: null,
      activeAttempt: 0,
      activeMaxAttempts: 0,
      runAllActive: false,
      pausedState: null,
      resumedInfo: null,
      error: null,
      statusNote: null,
    });
  },
}));
