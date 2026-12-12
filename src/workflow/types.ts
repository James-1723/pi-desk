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

export type WorkflowPauseReason = "verify_failed" | "review_failed" | "pi_exited";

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
  executor?: string;
  attempts?: number;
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
