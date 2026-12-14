import { formatCanonicalReviewRawOutput } from "./planCodec";
import { resolveMockOutcome } from "./retryPolicy";
import type {
  MockOutcomeMode,
  PlanStep,
  ReviewVerdict,
  StepReviewResult,
  StepVerifyResult,
  WorkflowAutoCommitPayload,
  WorkflowPlan,
  WorkflowStepDiffPayload,
} from "./types";

function delayWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Claude request cancelled by user."));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("Claude request cancelled by user."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function summarizeGoalTitle(goal: string): string {
  const cleaned = goal.replace(/\s+/g, " ").trim();
  if (!cleaned) return "Workspace Feature Implementation";
  if (cleaned.length <= 54) return cleaned;
  return `${cleaned.slice(0, 51).trimEnd()}…`;
}

/**
 * Generates a realistic multi-step WorkflowPlan in Browser Mock mode so users
 * can test the complete Plan -> PLAN.md -> Approve -> Execute -> Review loop
 * without requiring a live `claude` CLI binary.
 */
export async function mockClaudeGeneratePlan(
  goal: string,
  signal?: AbortSignal
): Promise<WorkflowPlan> {
  await delayWithAbort(550, signal);

  const trimmedGoal = goal.trim() || "Add structured Claude planning and review workflow";
  const now = new Date().toISOString();
  const title = summarizeGoalTitle(trimmedGoal);

  return {
    version: 1,
    title,
    goal: trimmedGoal,
    createdAt: now,
    updatedAt: now,
    approved: false,
    planner: "claude-mock",
    notes:
      "Generated in Mock mode. Edit PLAN.md or approve below to dispatch individual steps to Pi Coding Agent.",
    steps: [
      {
        id: "S1",
        title: "Define data contract and state schema",
        status: "pending",
        description: `Model the core types and validation helpers required for: ${trimmedGoal}. Keep existing interfaces backward-compatible.`,
        files: ["src/App.tsx", "src/store/useLayoutStore.ts"],
        verify: "npm run typecheck",
        core: true,
        acceptance: [
          "TypeScript strict mode compiles with zero errors",
          "Existing component props and keyboard shortcuts remain intact",
        ],
      },
      {
        id: "S2",
        title: "Implement core runtime logic and error handling",
        status: "pending",
        description:
          "Wire the primary execution path, handle cancellation and edge cases gracefully, and persist state updates.",
        files: ["src/store/usePiStore.ts", "src-tauri/src/pi/io.rs"],
        verify: "npm test",
        core: true,
        acceptance: [
          "Happy path updates state deterministically without race conditions",
          "Errors surface clearly without locking the UI controls",
        ],
      },
      {
        id: "S3",
        title: "Integrate UI controls across all three themes",
        status: "pending",
        description:
          "Render the workflow UI using semantic CSS tokens only (--surface*, --ink*, --accent*, --rule*, --status-*) so Vogue, Bauhaus, and Synthwave stay consistent.",
        files: ["src/styles/theme.ts", "README.md"],
        verify: "npm run build",
        core: false,
        acceptance: [
          "Zero hardcoded hex colors or residual glow when switching themes",
          "Production bundle builds cleanly with zero warnings",
        ],
      },
    ],
  };
}

export function mockGetStepDiff(step: PlanStep): WorkflowStepDiffPayload {
  const primaryFile = step.files[0] ?? "src/App.tsx";
  const diffStat = ` ${primaryFile} | 24 ++++++++++++++++++------\n 1 file changed, 18 insertions(+), 6 deletions(-)`;
  const diffText = [
    `diff --git a/${primaryFile} b/${primaryFile}`,
    `--- a/${primaryFile}`,
    `+++ b/${primaryFile}`,
    `@@ -1,6 +1,12 @@`,
    ` // Step ${step.id}: ${step.title}`,
    `+export const STEP_${step.id.replace(/[^A-Za-z0-9]/g, "_").toUpperCase()}_READY = true;`,
    ` // Verified target scope in mock workspace`,
  ].join("\n");

  return {
    isGitRepo: true,
    statusSummary: ` M ${primaryFile}`,
    diffStat,
    diffText,
    truncated: false,
  };
}

/**
 * Simulates executing a step's `verify` command in Browser Mock mode.
 */
export async function mockRunVerifyCommand(
  step: PlanStep,
  options: {
    mode: MockOutcomeMode;
    attempt?: number;
    signal?: AbortSignal;
  }
): Promise<StepVerifyResult> {
  const started = Date.now();
  await delayWithAbort(380, options.signal);

  const attempt = options.attempt ?? 1;
  const resolved = resolveMockOutcome(options.mode, attempt);
  const command = step.verify?.trim() || "npm run typecheck";
  const targetFile = step.files[0] ?? "src/App.tsx";
  const durationMs = Math.max(120, Date.now() - started);

  if (resolved === "pass") {
    return {
      command,
      passed: true,
      exitCode: 0,
      output: `$ ${command}\n✔ Verified ${targetFile} (attempt #${attempt}, 0 errors)`,
      durationMs,
      ranAt: new Date().toISOString(),
    };
  }

  return {
    command,
    passed: false,
    exitCode: 1,
    output: [
      `$ ${command}`,
      `${targetFile}(42,14): error TS2322: Type 'string | undefined' is not assignable to type 'string'.`,
      `Verify failed on attempt #${attempt} (exit code 1).`,
    ].join("\n"),
    durationMs,
    ranAt: new Date().toISOString(),
  };
}

/**
 * Simulates Claude CLI code review in Browser Mock mode, matching the
 * CODE_PROMPT format (VERDICT: PASS / FAIL, Traditional Chinese analysis,
 * English code symbols).
 */
export async function mockClaudeReviewStep(
  step: PlanStep,
  options: {
    outcome: MockOutcomeMode;
    attempt?: number;
    diffStat?: string;
    signal?: AbortSignal;
  }
): Promise<StepReviewResult> {
  await delayWithAbort(500, options.signal);

  const attempt = options.attempt ?? 1;
  const resolved = resolveMockOutcome(options.outcome, attempt);
  const verdict: ReviewVerdict = resolved === "fail" ? "FAIL" : "PASS";
  const targetFile = step.files[0] ?? "src/App.tsx";

  if (verdict === "PASS") {
    const summary = `步驟 ${step.id}（${step.title}）實作完整（第 ${attempt} 次嘗試），變更範圍聚焦於 \`${targetFile}\`，符合所有驗收標準且未影響既有功能。`;
    return {
      verdict: "PASS",
      summary,
      issues: [],
      fixes: [],
      rawOutput: formatCanonicalReviewRawOutput("PASS", summary, [], []),
      reviewer: "claude-mock",
      reviewedAt: new Date().toISOString(),
      ...(options.diffStat ? { diffStat: options.diffStat } : {}),
    };
  }

  const summary = `步驟 ${step.id}（第 ${attempt} 次嘗試）尚有 2 項邊界條件未處理，建議修正後重新執行並審查。`;
  const issues = [
    `\`${targetFile}\` 在輸入為空字串或中止事件觸發時未正確重置狀態。`,
    "缺少對應的錯誤提示回傳，可能導致 UI 狀態停留在進行中。",
  ];
  const fixes = [
    `在 \`${targetFile}\` 入口處補上防禦性檢查並於 \`finally\` 區段清理狀態。`,
    "將錯誤訊息回寫至 store 狀態並重跑 `npm run typecheck` 確認型別安全。",
  ];

  return {
    verdict: "FAIL",
    summary,
    issues,
    fixes,
    rawOutput: formatCanonicalReviewRawOutput("FAIL", summary, issues, fixes),
    reviewer: "claude-mock",
    reviewedAt: new Date().toISOString(),
    ...(options.diffStat ? { diffStat: options.diffStat } : {}),
  };
}

/**
 * Simulates local LM Studio (verify_action.py CODE_PROMPT) review in Browser Mock mode.
 */
export async function mockLocalReviewStep(
  step: PlanStep,
  options: {
    model: string;
    outcome: MockOutcomeMode;
    attempt?: number;
    diffStat?: string;
    signal?: AbortSignal;
  }
): Promise<StepReviewResult> {
  await delayWithAbort(320, options.signal);

  const attempt = options.attempt ?? 1;
  const resolved = resolveMockOutcome(options.outcome, attempt);
  const verdict: ReviewVerdict = resolved === "fail" ? "FAIL" : "PASS";
  const targetFile = step.files[0] ?? "src/App.tsx";
  const reviewer = `lmstudio-mock:${options.model || "google/gemma-4-12b-qat"}`;

  if (verdict === "PASS") {
    const summary = `本機初審通過：步驟 ${step.id}（${step.title}）對 \`${targetFile}\` 的修改結構清晰，符合驗收條件，無需升級至 Claude。`;
    return {
      verdict: "PASS",
      summary,
      issues: [],
      fixes: [],
      rawOutput: formatCanonicalReviewRawOutput("PASS", summary, [], []),
      reviewer,
      reviewedAt: new Date().toISOString(),
      ...(options.diffStat ? { diffStat: options.diffStat } : {}),
    };
  }

  const summary = `本機初審偵測到潛在風險（第 ${attempt} 次嘗試），建議升級至 Claude 進行深度複審。`;
  const issues = [
    `\`${targetFile}\` 缺少邊界狀態防呆檢查，可能於快速切換時出現競態條件。`,
  ];
  const fixes = [
    `於 \`${targetFile}\` 補上狀態鎖檢查，並由 Claude 確認整體架構相容性。`,
  ];

  return {
    verdict: "FAIL",
    summary,
    issues,
    fixes,
    rawOutput: formatCanonicalReviewRawOutput("FAIL", summary, issues, fixes),
    reviewer,
    reviewedAt: new Date().toISOString(),
    ...(options.diffStat ? { diffStat: options.diffStat } : {}),
  };
}

/**
 * Simulates an automatic git commit after a passing workflow step in Browser Mock mode.
 */
export async function mockAutoCommitStep(
  step: PlanStep,
  planTitle: string,
  signal?: AbortSignal
): Promise<WorkflowAutoCommitPayload> {
  await delayWithAbort(180, signal);

  const seed = `${planTitle}:${step.id}:${Date.now()}`;
  let hashNum = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hashNum ^= seed.charCodeAt(i);
    hashNum = Math.imul(hashNum, 0x01000193);
  }
  const shortHash = (hashNum >>> 0).toString(16).padStart(7, "0").slice(0, 7);

  return {
    committed: true,
    commitHash: shortHash,
    message: `chore(workflow): complete ${step.id} - ${step.title}`.slice(0, 72),
    filesChanged: Math.max(1, step.files.length),
    skippedReason: null,
  };
}
