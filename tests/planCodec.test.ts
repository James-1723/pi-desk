import assert from "node:assert/strict";
import test from "node:test";
import {
  buildStepExecutionPrompt,
  formatCanonicalReviewRawOutput,
  normalizeClaudePlanPayload,
  parsePlanFromMarkdown,
  parseReviewVerdictText,
  serializePlanToMarkdown,
} from "../src/workflow/planCodec.ts";
import type { WorkflowPlan } from "../src/workflow/types.ts";

function createSamplePlan(): WorkflowPlan {
  return {
    version: 1,
    title: "Add Claude Plan & Review Workflow (Stage 5)",
    goal: "Implement structured PLAN.md generation, approval gate, single-step Pi dispatch,\nand automated Claude code review in Traditional Chinese.",
    createdAt: "2026-12-11T13:50:00.000Z",
    updatedAt: "2026-12-11T13:55:00.000Z",
    approved: true,
    approvedAt: "2026-12-11T13:52:00.000Z",
    planner: "claude",
    notes: "Maintain semantic CSS variables only.\nKeep backward compatibility with Stages 1-4.",
    steps: [
      {
        id: "S1",
        title: "Create PLAN.md codec & schema normalizer",
        status: "passed",
        description:
          "Build lossless Markdown serializer/parser in `src/workflow/planCodec.ts`.\nEnsure multi-line descriptions and Traditional Chinese review blocks survive round-trip.",
        files: ["src/workflow/types.ts", "src/workflow/planCodec.ts"],
        verify: "npm test",
        acceptance: [
          "serializePlanToMarkdown followed by parsePlanFromMarkdown preserves every field",
          "Handles CRLF line endings and hand-edited checkboxes",
        ],
        executor: "pi-default",
        review: {
          verdict: "PASS",
          summary: "所有欄位在序列化與反序列化後完全一致，邊界條件處理完整。",
          issues: [],
          fixes: [],
          rawOutput: formatCanonicalReviewRawOutput(
            "PASS",
            "所有欄位在序列化與反序列化後完全一致，邊界條件處理完整。",
            [],
            []
          ),
          reviewer: "claude",
          reviewedAt: "2026-12-11T13:54:00.000Z",
          diffStat: "2 files changed, 310 insertions(+)",
        },
      },
      {
        id: "S2",
        title: "Wire Tauri Claude CLI commands",
        status: "failed",
        description: "Add `claude_generate_plan` and `claude_review_step` commands with JSON schema.",
        files: ["src-tauri/src/claude.rs", "src-tauri/src/lib.rs"],
        verify: "cargo check --manifest-path src-tauri/Cargo.toml",
        acceptance: [
          "Prefers structured_output before falling back to result parsing",
          "Kills active claude child process on cancel or app exit",
        ],
        review: {
          verdict: "FAIL",
          summary: "子程序取消路徑仍有遺漏，且未限制 git diff 長度。",
          issues: [
            "在 `claude_cancel` 呼叫後未重置執行狀態鎖。",
            "大型二進位檔或超長 diff 可能超出 CLI 參數上限。",
          ],
          fixes: [
            "改由 stdin 傳送審查 prompt 並將 diff 限制於 64KB 以內。",
            "使用 RAII guard 確保取消或失敗時一定釋放 active child 狀態。",
          ],
          rawOutput: formatCanonicalReviewRawOutput(
            "FAIL",
            "子程序取消路徑仍有遺漏，且未限制 git diff 長度。",
            [
              "在 `claude_cancel` 呼叫後未重置執行狀態鎖。",
              "大型二進位檔或超長 diff 可能超出 CLI 參數上限。",
            ],
            [
              "改由 stdin 傳送審查 prompt 並將 diff 限制於 64KB 以內。",
              "使用 RAII guard 確保取消或失敗時一定釋放 active child 狀態。",
            ]
          ),
          reviewer: "claude",
          reviewedAt: "2026-12-11T13:55:00.000Z",
          diffStat: "2 files changed, 240 insertions(+), 4 deletions(-)",
        },
      },
      {
        id: "S3",
        title: "Awaiting review step & empty files edge case",
        status: "awaiting_review",
        description: "Verify awaiting_review keeps [-] checkbox while preserving exact status.",
        files: [],
        acceptance: ["Status remains awaiting_review after round-trip"],
      },
      {
        id: "S4",
        title: "Pending & skipped steps",
        status: "skipped",
        description: "Optional cleanup step.",
        files: ["README.md"],
        acceptance: [],
      },
    ],
  };
}

test("PLAN.md round-trip preserves full WorkflowPlan losslessly", () => {
  const original = createSamplePlan();
  const markdown = serializePlanToMarkdown(original);
  const parsed = parsePlanFromMarkdown(markdown);

  assert.deepEqual(parsed, original);

  // Second round-trip is byte-for-byte idempotent
  const reserialized = serializePlanToMarkdown(parsed);
  assert.equal(reserialized, markdown);
});

test("parsePlanFromMarkdown respects CRLF line endings and manual checkbox edits", () => {
  const original = createSamplePlan();
  original.steps[0].status = "pending";
  const markdown = serializePlanToMarkdown(original)
    .replace("### [ ] S1:", "### [x] S1:")
    .replace(/\n/g, "\r\n");

  const parsed = parsePlanFromMarkdown(markdown);
  assert.equal(parsed.steps[0].status, "passed");
  assert.equal(parsed.steps[2].status, "awaiting_review");
});

test("parsePlanFromMarkdown parses minimal hand-written PLAN.md without frontmatter", () => {
  const handWritten = [
    "# Plan: Minimal Feature",
    "",
    "## Goal",
    "Ship a quick patch.",
    "",
    "## Steps",
    "",
    "### [ ] S1: Update config",
    "- **Files**: `src/config.ts`",
    "- **Description**:",
    "  Update timeout constant.",
    "- **Acceptance**:",
    "  - Timeout defaults to 30s",
    "",
  ].join("\n");

  const parsed = parsePlanFromMarkdown(handWritten);
  assert.equal(parsed.title, "Minimal Feature");
  assert.equal(parsed.goal, "Ship a quick patch.");
  assert.equal(parsed.approved, false);
  assert.equal(parsed.steps.length, 1);
  assert.equal(parsed.steps[0].id, "S1");
  assert.deepEqual(parsed.steps[0].files, ["src/config.ts"]);
  assert.equal(parsed.steps[0].description, "Update timeout constant.");
  assert.deepEqual(parsed.steps[0].acceptance, ["Timeout defaults to 30s"]);
});

test("parsePlanFromMarkdown throws descriptive error when no steps exist", () => {
  assert.throws(
    () => parsePlanFromMarkdown("# Plan: Empty\n\n## Goal\nNothing yet.\n"),
    /at least one step/i
  );
});

test("normalizeClaudePlanPayload validates and normalizes Claude structured output", () => {
  const normalized = normalizeClaudePlanPayload(
    {
      title: "Refactor Auth",
      goal: "Add middleware",
      notes: "Zero downtime",
      steps: [
        {
          id: "S1",
          title: "Add JWT helper",
          description: "Verify token signatures.",
          files: ["src/auth/jwt.ts"],
          verify: "npm run typecheck",
          acceptance: ["Rejects expired tokens"],
        },
      ],
    },
    "Fallback goal"
  );

  assert.equal(normalized.version, 1);
  assert.equal(normalized.approved, false);
  assert.equal(normalized.steps.length, 1);
  assert.equal(normalized.steps[0].status, "pending");
  assert.equal(normalized.steps[0].verify, "npm run typecheck");
});

test("parseReviewVerdictText extracts VERDICT: PASS/FAIL, issues, and fixes", () => {
  const rawFail = [
    "VERDICT: FAIL",
    "實作缺少錯誤處理。",
    "",
    "問題：",
    "- 未處理空陣列輸入",
    "- `timeout` 參數缺少上限檢查",
    "",
    "修正方案：",
    "- 加入 `if (items.length === 0) return []`",
    "- 限制 `timeout` 介於 1000 與 180000 毫秒之間",
  ].join("\n");

  const parsedFail = parseReviewVerdictText(rawFail, "claude", "1 file changed");
  assert.equal(parsedFail.verdict, "FAIL");
  assert.equal(parsedFail.summary, "實作缺少錯誤處理。");
  assert.deepEqual(parsedFail.issues, [
    "未處理空陣列輸入",
    "`timeout` 參數缺少上限檢查",
  ]);
  assert.deepEqual(parsedFail.fixes, [
    "加入 `if (items.length === 0) return []`",
    "限制 `timeout` 介於 1000 與 180000 毫秒之間",
  ]);
  assert.equal(parsedFail.diffStat, "1 file changed");

  const parsedPass = parseReviewVerdictText("VERDICT: PASS\n程式碼簡潔且符合所有驗收標準。");
  assert.equal(parsedPass.verdict, "PASS");
  assert.equal(parsedPass.issues.length, 0);
});

test("buildStepExecutionPrompt embeds previous FAIL review feedback on re-run", () => {
  const plan = createSamplePlan();
  const prompt = buildStepExecutionPrompt(plan, plan.steps[1]);

  assert.match(prompt, /Execute ONLY step S2/);
  assert.match(prompt, /Previous Claude Review Feedback/);
  assert.match(prompt, /改由 stdin 傳送審查 prompt/);
});

test("PLAN.md round-trip preserves attempts, verifying status, and verifyResult", () => {
  const plan = createSamplePlan();
  plan.steps[0].attempts = 2;
  plan.steps[0].verifyResult = {
    command: "npm test && npm run typecheck",
    passed: true,
    exitCode: 0,
    output: "pass 8\nfail 0",
    durationMs: 412,
    ranAt: "2026-12-12T15:05:00.000Z",
  };
  plan.steps[1].attempts = 3;
  plan.steps[1].verifyResult = {
    command: "cargo check --manifest-path src-tauri/Cargo.toml",
    passed: false,
    exitCode: null,
    output: "error[E0308]: mismatched types\n... [output truncated] ...",
    durationMs: 180000,
    timedOut: true,
    truncated: true,
    ranAt: "2026-12-12T15:08:00.000Z",
  };
  plan.steps[2].status = "verifying";

  const markdown = serializePlanToMarkdown(plan);
  const parsed = parsePlanFromMarkdown(markdown);

  assert.deepEqual(parsed, plan);
  assert.equal(serializePlanToMarkdown(parsed), markdown);
});

test("buildStepExecutionPrompt embeds verify failure output, retry counter, and user hint", () => {
  const plan = createSamplePlan();
  const step = plan.steps[0];
  const prompt = buildStepExecutionPrompt(plan, step, {
    attempt: 2,
    maxAttempts: 3,
    verifyFailure: {
      command: "npm run typecheck",
      passed: false,
      exitCode: 2,
      output: "src/App.tsx(18,7): error TS2322: Type 'number' is not assignable to type 'string'.",
      durationMs: 920,
      ranAt: "2026-12-12T15:10:00.000Z",
    },
    userHint: "Keep existing props backward-compatible.",
  });

  assert.match(prompt, /Retry Attempt: 2 of 3/);
  assert.match(prompt, /Previous Verification Failure \(MUST FIX\)/);
  assert.match(prompt, /Command: `npm run typecheck` \(exit code 2\)/);
  assert.match(prompt, /error TS2322/);
  assert.match(prompt, /Additional User Guidance/);
  assert.match(prompt, /Keep existing props backward-compatible/);
});

test("PLAN.md round-trip preserves commitHash and review executor/retry metadata", () => {
  const plan = createSamplePlan();
  plan.steps[0].executor = "lmstudio-gemma-4";
  plan.steps[0].commitHash = "a1b2c3d";
  plan.steps[0].review = {
    ...plan.steps[0].review!,
    executorId: "lmstudio-gemma-4",
    executorModel: "lmstudio/google/gemma-4-12b-qat",
    attempt: 2,
    retries: 1,
  };

  const markdown = serializePlanToMarkdown(plan);
  const parsed = parsePlanFromMarkdown(markdown);

  assert.deepEqual(parsed, plan);
  assert.equal(parsed.steps[0].commitHash, "a1b2c3d");
  assert.equal(parsed.steps[0].review?.executorModel, "lmstudio/google/gemma-4-12b-qat");
  assert.equal(parsed.steps[0].review?.retries, 1);
  assert.equal(serializePlanToMarkdown(parsed), markdown);
});

test("PLAN.md round-trip preserves explicit core true/false flags on steps", () => {
  const plan = createSamplePlan();
  plan.steps[0].core = true;
  plan.steps[3].core = false;

  const markdown = serializePlanToMarkdown(plan);
  assert.match(markdown, /- \*\*Core\*\*: `true`/);
  assert.match(markdown, /- \*\*Core\*\*: `false`/);

  const parsed = parsePlanFromMarkdown(markdown);
  assert.equal(parsed.steps[0].core, true);
  assert.equal(parsed.steps[1].core, undefined);
  assert.equal(parsed.steps[3].core, false);
  assert.deepEqual(parsed, plan);
});
