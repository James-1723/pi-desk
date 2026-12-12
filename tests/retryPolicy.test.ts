import assert from "node:assert/strict";
import test from "node:test";
import {
  clampMaxRetries,
  DEFAULT_MAX_RETRIES,
  findNextRunnableStep,
  getMaxAttempts,
  isStepRunnable,
  MAX_MAX_RETRIES,
  MIN_MAX_RETRIES,
  resolveMockOutcome,
  shouldAutoRetry,
  summarizePlanProgress,
} from "../src/workflow/retryPolicy.ts";
import type { PlanStep } from "../src/workflow/types.ts";

function makeStep(id: string, status: PlanStep["status"]): PlanStep {
  return {
    id,
    title: `Step ${id}`,
    status,
    description: "",
    files: [],
    acceptance: [],
  };
}

test("clampMaxRetries and getMaxAttempts enforce valid bounds", () => {
  assert.equal(clampMaxRetries(Number.NaN), DEFAULT_MAX_RETRIES);
  assert.equal(clampMaxRetries(-3), MIN_MAX_RETRIES);
  assert.equal(clampMaxRetries(99), MAX_MAX_RETRIES);
  assert.equal(clampMaxRetries(2.9), 2);

  assert.equal(getMaxAttempts(2, true), 3);
  assert.equal(getMaxAttempts(0, true), 1);
  assert.equal(getMaxAttempts(4, false), 1);
});

test("shouldAutoRetry stops once attempt reaches maxAttempts or auto-retry is off", () => {
  assert.equal(shouldAutoRetry(1, 3, true), true);
  assert.equal(shouldAutoRetry(2, 3, true), true);
  assert.equal(shouldAutoRetry(3, 3, true), false);
  assert.equal(shouldAutoRetry(1, 3, false), false);
});

test("findNextRunnableStep and summarizePlanProgress handle mixed step statuses", () => {
  const steps: PlanStep[] = [
    makeStep("S1", "passed"),
    makeStep("S2", "skipped"),
    makeStep("S3", "failed"),
    makeStep("S4", "pending"),
  ];

  assert.equal(isStepRunnable(steps[0]), false);
  assert.equal(isStepRunnable(steps[1]), false);
  assert.equal(isStepRunnable(steps[2]), true);
  assert.equal(isStepRunnable(steps[3]), true);

  assert.equal(findNextRunnableStep(steps)?.id, "S3");
  assert.equal(findNextRunnableStep(steps, 3)?.id, "S4");
  assert.equal(findNextRunnableStep([makeStep("S1", "passed"), makeStep("S2", "skipped")]), null);

  assert.deepEqual(summarizePlanProgress(steps), {
    total: 4,
    passed: 1,
    skipped: 1,
    failed: 1,
    remaining: 2,
  });
});

test("resolveMockOutcome supports pass, fail_once, and fail modes", () => {
  assert.equal(resolveMockOutcome("pass", 1), "pass");
  assert.equal(resolveMockOutcome("fail_once", 1), "fail");
  assert.equal(resolveMockOutcome("fail_once", 2), "pass");
  assert.equal(resolveMockOutcome("fail", 1), "fail");
  assert.equal(resolveMockOutcome("fail", 5), "fail");
});
