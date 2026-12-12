import type { ThinkingLevel } from "../pi/protocol";

export type WorkflowPhase =
  | "idle"
  | "planning"
  | "draft"
  | "approved"
  | "executing"
  | "verifying"
  | "reviewing"
  | "paused"
  | "completed"
  | "error";

export type PlanStepStatus =
  | "pending"
  | "in_progress"
  | "verifying"
  | "awaiting_review"
  | "passed"
  | "failed"
  | "skipped";

export type ReviewVerdict = "PASS" | "FAIL";

export type MockOutcomeMode = "pass" | "fail_once" | "fail";

export type ReviewPolicy = "every" | "core-only" | "local-first";

export interface LocalReviewerConfig {
  endpoint: string;
  model: string;
  temperature: number;
}

export type WorkflowPauseReason = "verify_failed" | "review_failed" | "pi_exited";

export interface WorkflowExecutorProfile {
  id: string;
  label: string;
  provider: string;
  modelId: string;
  thinkingLevel?: ThinkingLevel;
  builtIn?: boolean;
  notes?: string;
}

export type WorkflowReviewLogEvent =
  | "verify_fail"
  | "review_pass"
  | "review_fail"
  | "review_skipped"
  | "local_escalate"
  | "auto_commit"
  | "manual_override"
  | "skipped";

export interface WorkflowReviewLogEntry {
  id: string;
  timestamp: string;
  stepId: string;
  stepTitle: string;
  event: WorkflowReviewLogEvent;
  executorId: string;
  executorModel: string;
  reviewer: string;
  attempt: number;
  retries: number;
  verdict?: ReviewVerdict;
  summary: string;
  commitHash?: string;
}

export interface WorkflowPausedState {
  stepId: string;
  reason: WorkflowPauseReason;
  attemptsUsed: number;
  maxAttempts: number;
  runAllActive: boolean;
  message: string;
}

export interface StepVerifyResult {
  command: string;
  passed: boolean;
  exitCode: number | null;
  output: string;
  durationMs: number;
  timedOut?: boolean;
  truncated?: boolean;
  ranAt: string;
}

export interface StepReviewResult {
  verdict: ReviewVerdict;
  summary: string;
  issues: string[];
  fixes: string[];
  rawOutput: string;
  reviewer: string;
  reviewedAt: string;
  diffStat?: string;
  executorId?: string;
  executorModel?: string;
  attempt?: number;
  retries?: number;
}

export interface StepExecutionRetryContext {
  attempt: number;
  maxAttempts: number;
  userHint?: string;
  verifyFailure?: StepVerifyResult;
  reviewFailure?: StepReviewResult;
}

export interface PlanStep {
  id: string;
  title: string;
  status: PlanStepStatus;
  description: string;
  files: string[];
  verify?: string;
  acceptance: string[];
  core?: boolean;
  executor?: string;
  attempts?: number;
  commitHash?: string;
  verifyResult?: StepVerifyResult;
  review?: StepReviewResult;
}

export interface WorkflowPlan {
  version: 1;
  title: string;
  goal: string;
  createdAt: string;
  updatedAt: string;
  approved: boolean;
  approvedAt?: string;
  planner: string;
  notes?: string;
  steps: PlanStep[];
}

export interface ClaudePathInfo {
  path: string | null;
  customPath: string | null;
  mergedPath: string;
}

export interface ClaudePlanPayload {
  planJson: unknown;
  rawOutput: string;
  sessionId?: string | null;
  costUsd?: number | null;
  durationMs?: number | null;
  model?: string | null;
}

export interface ClaudeReviewPayload {
  verdict: ReviewVerdict;
  summary: string;
  issues: string[];
  fixes: string[];
  rawOutput: string;
  reviewer: string;
  durationMs?: number | null;
}

export interface WorkflowPlanFileReadPayload {
  exists: boolean;
  path: string;
  content: string | null;
  planJsonExists?: boolean;
  planJsonPath?: string;
  planJsonContent?: string | null;
  planMdModifiedMs?: number | null;
  planJsonModifiedMs?: number | null;
}

export type WorkflowPlanResumeSource = "plan_md" | "plan_json" | "synced";

export interface WorkflowPlanResumeInfo {
  source: WorkflowPlanResumeSource;
  restoredAt: string;
  interruptedStepIds: string[];
  warning?: string;
  nextStepId: string | null;
}

export interface LocalReviewRequest {
  cwd: string;
  endpoint: string;
  model: string;
  temperature: number;
  planTitle: string;
  planGoal: string;
  stepId: string;
  stepTitle: string;
  stepDescription: string;
  stepFiles: string[];
  stepAcceptance: string[];
  executionSummary: string;
  diffText: string;
  diffStat: string;
  verifyCommand?: string;
  verifyPassed?: boolean;
  verifyOutput?: string;
}

export interface WorkflowPlanFileWritePayload {
  planMdPath: string;
  planJsonPath: string;
}

export interface WorkflowStepDiffPayload {
  isGitRepo: boolean;
  statusSummary: string;
  diffStat: string;
  diffText: string;
  truncated: boolean;
}

export interface WorkflowVerifyPayload {
  command: string;
  passed: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  output: string;
  durationMs: number;
  timedOut: boolean;
  truncated: boolean;
}

export interface WorkflowAutoCommitPayload {
  committed: boolean;
  commitHash: string | null;
  message: string;
  filesChanged: number;
  skippedReason: string | null;
}

export interface WorkflowReviewLogReadPayload {
  exists: boolean;
  path: string;
  content: string | null;
}
