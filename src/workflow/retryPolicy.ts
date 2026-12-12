import type { MockOutcomeMode, PlanStep } from "./types";

export const DEFAULT_MAX_RETRIES = 2;
export const MIN_MAX_RETRIES = 0;
export const MAX_MAX_RETRIES = 5;

export function clampMaxRetries(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MAX_RETRIES;
  return Math.max(MIN_MAX_RETRIES, Math.min(MAX_MAX_RETRIES, Math.floor(value)));
}

/**
 * Total attempts for a step = 1 initial attempt + maxRetries automatic retries.
 */
export function getMaxAttempts(maxRetries: number, autoRetryEnabled = true): number {
  if (!autoRetryEnabled) return 1;
  return clampMaxRetries(maxRetries) + 1;
}

export function shouldAutoRetry(
  attempt: number,
  maxAttempts: number,
  autoRetryEnabled = true
): boolean {
  return autoRetryEnabled && attempt < maxAttempts;
}

export function isStepRunnable(step: PlanStep): boolean {
  return step.status !== "passed" && step.status !== "skipped";
}

export function findNextRunnableStep(steps: PlanStep[], startIndex = 0): PlanStep | null {
  for (let i = Math.max(0, startIndex); i < steps.length; i += 1) {
    if (isStepRunnable(steps[i])) {
      return steps[i];
    }
  }
  return null;
}

export interface PlanProgressSummary {
  total: number;
  passed: number;
  skipped: number;
  failed: number;
  remaining: number;
}

export function summarizePlanProgress(steps: PlanStep[]): PlanProgressSummary {
  let passed = 0;
  let skipped = 0;
  let failed = 0;
  let remaining = 0;

  for (const step of steps) {
    if (step.status === "passed") {
      passed += 1;
    } else if (step.status === "skipped") {
      skipped += 1;
    } else {
      remaining += 1;
      if (step.status === "failed") {
        failed += 1;
      }
    }
  }

  return {
    total: steps.length,
    passed,
    skipped,
    failed,
    remaining,
  };
}

/**
 * Resolves whether a mock verify or mock review run passes on the given 1-based attempt.
 */
export function resolveMockOutcome(mode: MockOutcomeMode, attempt = 1): "pass" | "fail" {
  if (mode === "pass") return "pass";
  if (mode === "fail_once") return attempt <= 1 ? "fail" : "pass";
  return "fail";
}
