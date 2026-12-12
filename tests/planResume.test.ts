import assert from "node:assert/strict";
import test from "node:test";
import { serializePlanToMarkdown } from "../src/workflow/planCodec.ts";
import {
  normalizeInterruptedSteps,
  parsePlanJsonString,
  reconcileWorkspacePlan,
} from "../src/workflow/planResume.ts";
import type { WorkflowPlan } from "../src/workflow/types.ts";

function makePlan(overrides: Partial<WorkflowPlan> = {}): WorkflowPlan {
  return {
    version: 1,
    title: "Stage 8 Resume Test",
    goal: "Restore progress cleanly on startup",
    createdAt: "2026-12-13T00:00:00.000Z",
    updatedAt: "2026-12-13T00:05:00.000Z",
    approved: true,
    approvedAt: "2026-12-13T00:01:00.000Z",
    planner: "claude",
    steps: [
      {
        id: "S1",
        title: "First step",
        status: "passed",
        description: "Done",
        files: ["src/a.ts"],
        acceptance: ["Compiles"],
        core: true,
        attempts: 1,
      },
      {
        id: "S2",
        title: "Second step",
        status: "pending",
        description: "Pending work",
        files: ["src/b.ts"],
        acceptance: ["Tests pass"],
        core: true,
      },
      {
        id: "S3",
        title: "Docs update",
        status: "pending",
        description: "Update README",
        files: ["README.md"],
        acceptance: ["Accurate"],
        core: false,
      },
    ],
    ...overrides,
  };
}

test("normalizeInterruptedSteps resets in_progress and verifying steps while keeping awaiting_review", () => {
  const plan = makePlan({
    steps: [
      {
        id: "S1",
        title: "Interrupted fresh",
        status: "in_progress",
        description: "",
        files: [],
        acceptance: [],
      },
      {
        id: "S2",
        title: "Interrupted after prior fail",
        status: "verifying",
        description: "",
        files: [],
        acceptance: [],
        verifyResult: {
          command: "npm test",
          passed: false,
          exitCode: 1,
          output: "fail",
          durationMs: 100,
          ranAt: "2026-12-13T00:04:00.000Z",
        },
      },
      {
        id: "S3",
        title: "Ready for review",
        status: "awaiting_review",
        description: "",
        files: [],
        acceptance: [],
      },
    ],
  });

  const result = normalizeInterruptedSteps(plan);
  assert.deepEqual(result.interruptedStepIds, ["S1", "S2"]);
  assert.equal(result.plan.steps[0].status, "pending");
  assert.equal(result.plan.steps[1].status, "failed");
  assert.equal(result.plan.steps[2].status, "awaiting_review");
});

test("reconcileWorkspacePlan falls back to .pi-plan/plan.json when PLAN.md is missing or corrupted", () => {
  const plan = makePlan();
  const planJson = JSON.stringify(plan, null, 2);

  // Missing PLAN.md
  const r1 = reconcileWorkspacePlan({
    planMdContent: null,
    planJsonContent: planJson,
  });
  assert.ok(r1);
  assert.equal(r1.source, "plan_json");
  assert.equal(r1.needsPersist, true);
  assert.equal(r1.nextStepId, "S2");
  assert.equal(r1.plan.steps[0].status, "passed");

  // Corrupted PLAN.md -> falls back with warning
  const r2 = reconcileWorkspacePlan({
    planMdContent: "# Broken Plan without steps\n",
    planJsonContent: planJson,
  });
  assert.ok(r2);
  assert.equal(r2.source, "plan_json");
  assert.ok(r2.warning && /plan\.json/i.test(r2.warning));
});

test("reconcileWorkspacePlan respects newer manual edits in PLAN.md and preserves json metadata", () => {
  const jsonPlan = makePlan();
  jsonPlan.steps[0].commitHash = "abc1234";
  jsonPlan.steps[0].attempts = 2;

  const editedMd = serializePlanToMarkdown(makePlan()).replace(
    "### [ ] S2: Second step",
    "### [x] S2: Second step"
  );

  const result = reconcileWorkspacePlan({
    planMdContent: editedMd,
    planJsonContent: JSON.stringify(jsonPlan),
    planMdModifiedMs: 200_000,
    planJsonModifiedMs: 100_000,
  });

  assert.ok(result);
  assert.equal(result.source, "plan_md");
  assert.equal(result.needsPersist, true);
  assert.equal(result.plan.steps[1].status, "passed");
  assert.equal(result.plan.steps[0].commitHash, "abc1234");
  assert.equal(result.nextStepId, "S3");
});

test("reconcileWorkspacePlan prefers strictly newer .pi-plan/plan.json", () => {
  const oldMdPlan = makePlan();
  const newerJsonPlan = makePlan({
    updatedAt: "2026-12-13T00:10:00.000Z",
  });
  newerJsonPlan.steps[1].status = "passed";

  const result = reconcileWorkspacePlan({
    planMdContent: serializePlanToMarkdown(oldMdPlan),
    planJsonContent: JSON.stringify(newerJsonPlan),
    planMdModifiedMs: 100_000,
    planJsonModifiedMs: 110_000,
  });

  assert.ok(result);
  assert.equal(result.source, "plan_json");
  assert.equal(result.needsPersist, true);
  assert.equal(result.plan.steps[1].status, "passed");
  assert.equal(result.nextStepId, "S3");
});

test("parsePlanJsonString returns null on invalid JSON or empty steps", () => {
  assert.equal(parsePlanJsonString("not json"), null);
  assert.equal(parsePlanJsonString(JSON.stringify({ version: 1, steps: [] })), null);
});
