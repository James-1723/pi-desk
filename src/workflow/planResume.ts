import { parsePlanFromMarkdown } from "./planCodec.ts";
import { findNextRunnableStep } from "./retryPolicy.ts";
import type {
  PlanStep,
  PlanStepStatus,
  WorkflowPlan,
  WorkflowPlanResumeSource,
} from "./types";

const VALID_STEP_STATUSES = new Set<PlanStepStatus>([
  "pending",
  "in_progress",
  "verifying",
  "awaiting_review",
  "passed",
  "failed",
  "skipped",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function normalizeStepFromJson(raw: unknown, index: number): PlanStep | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `S${index + 1}`;
  const title =
    typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : `Step ${index + 1}`;
  const rawStatus = typeof raw.status === "string" ? (raw.status.trim() as PlanStepStatus) : "pending";
  const status: PlanStepStatus = VALID_STEP_STATUSES.has(rawStatus) ? rawStatus : "pending";
  const description = typeof raw.description === "string" ? raw.description : "";
  const files = Array.isArray(raw.files)
    ? raw.files.filter((f): f is string => typeof f === "string" && f.trim().length > 0)
    : [];
  const acceptance = Array.isArray(raw.acceptance)
    ? raw.acceptance.filter((a): a is string => typeof a === "string" && a.trim().length > 0)
    : [];
  const verify =
    typeof raw.verify === "string" && raw.verify.trim() ? raw.verify.trim() : undefined;
  const core = typeof raw.core === "boolean" ? raw.core : undefined;
  const executor =
    typeof raw.executor === "string" && raw.executor.trim() ? raw.executor.trim() : undefined;
  const attempts =
    typeof raw.attempts === "number" && Number.isFinite(raw.attempts) && raw.attempts >= 0
      ? Math.floor(raw.attempts)
      : undefined;
  const commitHash =
    typeof raw.commitHash === "string" && raw.commitHash.trim() ? raw.commitHash.trim() : undefined;

  const verifyResult =
    isRecord(raw.verifyResult) &&
    typeof raw.verifyResult.command === "string" &&
    typeof raw.verifyResult.passed === "boolean"
      ? {
          command: raw.verifyResult.command,
          passed: raw.verifyResult.passed,
          exitCode:
            typeof raw.verifyResult.exitCode === "number" ? raw.verifyResult.exitCode : null,
          output: typeof raw.verifyResult.output === "string" ? raw.verifyResult.output : "",
          durationMs:
            typeof raw.verifyResult.durationMs === "number" && Number.isFinite(raw.verifyResult.durationMs)
              ? Math.max(0, Math.round(raw.verifyResult.durationMs))
              : 0,
          ...(raw.verifyResult.timedOut === true ? { timedOut: true } : {}),
          ...(raw.verifyResult.truncated === true ? { truncated: true } : {}),
          ranAt:
            typeof raw.verifyResult.ranAt === "string" && raw.verifyResult.ranAt.trim()
              ? raw.verifyResult.ranAt
              : new Date().toISOString(),
        }
      : undefined;

  const review =
    isRecord(raw.review) &&
    (raw.review.verdict === "PASS" || raw.review.verdict === "FAIL")
      ? {
          verdict: raw.review.verdict === "PASS" ? ("PASS" as const) : ("FAIL" as const),
          summary: typeof raw.review.summary === "string" ? raw.review.summary : "",
          issues: Array.isArray(raw.review.issues)
            ? raw.review.issues.filter((i): i is string => typeof i === "string")
            : [],
          fixes: Array.isArray(raw.review.fixes)
            ? raw.review.fixes.filter((f): f is string => typeof f === "string")
            : [],
          rawOutput: typeof raw.review.rawOutput === "string" ? raw.review.rawOutput : "",
          reviewer:
            typeof raw.review.reviewer === "string" && raw.review.reviewer.trim()
              ? raw.review.reviewer.trim()
              : "claude",
          reviewedAt:
            typeof raw.review.reviewedAt === "string" && raw.review.reviewedAt.trim()
              ? raw.review.reviewedAt
              : new Date().toISOString(),
          ...(typeof raw.review.diffStat === "string" && raw.review.diffStat.trim()
            ? { diffStat: raw.review.diffStat }
            : {}),
          ...(typeof raw.review.executorId === "string" && raw.review.executorId.trim()
            ? { executorId: raw.review.executorId }
            : {}),
          ...(typeof raw.review.executorModel === "string" && raw.review.executorModel.trim()
            ? { executorModel: raw.review.executorModel }
            : {}),
          ...(typeof raw.review.attempt === "number" && Number.isFinite(raw.review.attempt)
            ? { attempt: Math.floor(raw.review.attempt) }
            : {}),
          ...(typeof raw.review.retries === "number" && Number.isFinite(raw.review.retries)
            ? { retries: Math.max(0, Math.floor(raw.review.retries)) }
            : {}),
        }
      : undefined;

  return {
    id,
    title,
    status,
    description,
    files,
    ...(verify ? { verify } : {}),
    acceptance,
    ...(typeof core === "boolean" ? { core } : {}),
    ...(executor ? { executor } : {}),
    ...(attempts !== undefined ? { attempts } : {}),
    ...(commitHash ? { commitHash } : {}),
    ...(verifyResult ? { verifyResult } : {}),
    ...(review ? { review } : {}),
  };
}

/**
 * Safely parses and validates `.pi-plan/plan.json` into a WorkflowPlan.
 */
export function parsePlanJsonString(raw: string | null | undefined): WorkflowPlan | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!isRecord(parsed) || !Array.isArray(parsed.steps) || parsed.steps.length === 0) {
      return null;
    }

    const steps = parsed.steps
      .map((s, idx) => normalizeStepFromJson(s, idx))
      .filter((s): s is PlanStep => s !== null);
    if (steps.length === 0) return null;

    const nowIso = new Date().toISOString();
    return {
      version: 1,
      title:
        typeof parsed.title === "string" && parsed.title.trim()
          ? parsed.title.trim()
          : "Implementation Plan",
      goal: typeof parsed.goal === "string" ? parsed.goal : "",
      createdAt:
        typeof parsed.createdAt === "string" && parsed.createdAt.trim()
          ? parsed.createdAt
          : nowIso,
      updatedAt:
        typeof parsed.updatedAt === "string" && parsed.updatedAt.trim()
          ? parsed.updatedAt
          : nowIso,
      approved: Boolean(parsed.approved),
      ...(typeof parsed.approvedAt === "string" && parsed.approvedAt.trim()
        ? { approvedAt: parsed.approvedAt }
        : {}),
      planner:
        typeof parsed.planner === "string" && parsed.planner.trim()
          ? parsed.planner.trim()
          : "claude",
      ...(typeof parsed.notes === "string" && parsed.notes.trim() ? { notes: parsed.notes } : {}),
      steps,
    };
  } catch {
    return null;
  }
}

/**
 * Resets transient in-flight statuses (`in_progress`, `verifying`) left behind by an abrupt
 * shutdown or reload so the restored plan is immediately resumable without stuck controls.
 */
export function normalizeInterruptedSteps(plan: WorkflowPlan): {
  plan: WorkflowPlan;
  interruptedStepIds: string[];
} {
  const interruptedStepIds: string[] = [];

  const steps = plan.steps.map((step) => {
    if (step.status !== "in_progress" && step.status !== "verifying") {
      return step;
    }
    interruptedStepIds.push(step.id);
    const hasFailure =
      (step.verifyResult && !step.verifyResult.passed) ||
      (step.review && step.review.verdict === "FAIL");
    return {
      ...step,
      status: (hasFailure ? "failed" : "pending") as PlanStepStatus,
    };
  });

  if (interruptedStepIds.length === 0) {
    return { plan, interruptedStepIds };
  }

  return {
    plan: {
      ...plan,
      updatedAt: new Date().toISOString(),
      steps,
    },
    interruptedStepIds,
  };
}

function mergeJsonMetadataIntoMarkdownPlan(
  mdPlan: WorkflowPlan,
  jsonPlan: WorkflowPlan
): WorkflowPlan {
  const jsonStepsById = new Map(jsonPlan.steps.map((s) => [s.id, s]));

  const steps = mdPlan.steps.map((step) => {
    const companion = jsonStepsById.get(step.id);
    if (!companion) return step;

    const merged: PlanStep = { ...step };
    if (merged.attempts === undefined && companion.attempts !== undefined) {
      merged.attempts = companion.attempts;
    }
    if (!merged.commitHash && companion.commitHash) {
      merged.commitHash = companion.commitHash;
    }
    if (!merged.verifyResult && companion.verifyResult) {
      merged.verifyResult = companion.verifyResult;
    }
    if (!merged.review && companion.review) {
      merged.review = companion.review;
    } else if (merged.review && companion.review && companion.review.rawOutput) {
      // Preserve verbatim rawOutput from plan.json if review verdict & timestamp match
      if (
        merged.review.verdict === companion.review.verdict &&
        merged.review.reviewedAt === companion.review.reviewedAt
      ) {
        merged.review = {
          ...merged.review,
          rawOutput: companion.review.rawOutput,
        };
      }
    }
    return merged;
  });

  return {
    ...mdPlan,
    steps,
  };
}

function parseTimestampMs(iso: string | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export interface ReconcileWorkspacePlanInput {
  planMdContent?: string | null;
  planJsonContent?: string | null;
  planMdModifiedMs?: number | null;
  planJsonModifiedMs?: number | null;
}

export interface ReconcileWorkspacePlanResult {
  plan: WorkflowPlan;
  source: WorkflowPlanResumeSource;
  needsPersist: boolean;
  interruptedStepIds: string[];
  warning?: string;
  nextStepId: string | null;
}

/**
 * Reconciles `PLAN.md` and `.pi-plan/plan.json` on startup or workspace switch.
 * - Prefers `PLAN.md` when human-edited or matching in timestamp, enriching with non-conflicting
 *   metadata from `.pi-plan/plan.json`.
 * - Falls back seamlessly to `.pi-plan/plan.json` if `PLAN.md` is missing or malformed, or when
 *   `.pi-plan/plan.json` is strictly newer (e.g. crash before `PLAN.md` flush).
 * - Normalizes interrupted `in_progress`/`verifying` steps so the user can resume cleanly.
 */
export function reconcileWorkspacePlan(
  input: ReconcileWorkspacePlanInput
): ReconcileWorkspacePlanResult | null {
  let mdPlan: WorkflowPlan | null = null;
  let mdError: string | null = null;

  if (input.planMdContent && input.planMdContent.trim()) {
    try {
      mdPlan = parsePlanFromMarkdown(input.planMdContent);
    } catch (err) {
      mdError = err instanceof Error ? err.message : String(err);
    }
  }

  const jsonPlan = parsePlanJsonString(input.planJsonContent);

  if (!mdPlan && !jsonPlan) {
    return null;
  }

  let selectedPlan: WorkflowPlan;
  let source: WorkflowPlanResumeSource;
  let needsPersist = false;
  let warning: string | undefined;

  if (mdPlan && !jsonPlan) {
    selectedPlan = mdPlan;
    source = "plan_md";
    needsPersist = true; // Regenerate missing .pi-plan/plan.json
  } else if (!mdPlan && jsonPlan) {
    selectedPlan = jsonPlan;
    source = "plan_json";
    needsPersist = true; // Regenerate missing/damaged PLAN.md
    if (mdError) {
      warning = `PLAN.md could not be parsed (${mdError}); restored progress from .pi-plan/plan.json.`;
    }
  } else {
    // Both parsed cleanly
    const mdMtime = input.planMdModifiedMs ?? parseTimestampMs(mdPlan!.updatedAt);
    const jsonMtime = input.planJsonModifiedMs ?? parseTimestampMs(jsonPlan!.updatedAt);
    const mdUpdatedMs = parseTimestampMs(mdPlan!.updatedAt);
    const jsonUpdatedMs = parseTimestampMs(jsonPlan!.updatedAt);

    // Prefer plan.json only if it is meaningfully newer (> 1500ms) than PLAN.md
    const jsonStrictlyNewer =
      jsonMtime > mdMtime + 1500 ||
      (Math.abs(jsonMtime - mdMtime) <= 1500 && jsonUpdatedMs > mdUpdatedMs + 1500);

    if (jsonStrictlyNewer) {
      selectedPlan = jsonPlan!;
      source = "plan_json";
      needsPersist = true;
    } else {
      selectedPlan = mergeJsonMetadataIntoMarkdownPlan(mdPlan!, jsonPlan!);
      const mdNewerThanJson = mdMtime > jsonMtime + 1500;
      source = mdNewerThanJson ? "plan_md" : "synced";
      needsPersist = mdNewerThanJson;
    }
  }

  const normalized = normalizeInterruptedSteps(selectedPlan);
  if (normalized.interruptedStepIds.length > 0) {
    needsPersist = true;
  }

  const nextStep = findNextRunnableStep(normalized.plan.steps);

  return {
    plan: normalized.plan,
    source,
    needsPersist,
    interruptedStepIds: normalized.interruptedStepIds,
    ...(warning ? { warning } : {}),
    nextStepId: nextStep?.id ?? null,
  };
}
