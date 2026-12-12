export type WorkflowPhase =
  | "idle"
  | "planning"
  | "draft"
  | "approved"
  | "executing"
  | "reviewing"
  | "completed"
  | "error";

export type PlanStepStatus =
  | "pending"
  | "in_progress"
  | "awaiting_review"
  | "passed"
  | "failed"
  | "skipped";

export type ReviewVerdict = "PASS" | "FAIL";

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

export interface PlanStep {
  id: string;
  title: string;
  status: PlanStepStatus;
  description: string;
  files: string[];
  verify?: string;
  acceptance: string[];
  executor?: string;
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
