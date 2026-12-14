import type { PlanStep, ReviewPolicy } from "./types";

export const DEFAULT_REVIEW_POLICY: ReviewPolicy = "every";
export const DEFAULT_LOCAL_REVIEWER_ENDPOINT = "http://localhost:1234/v1/chat/completions";
export const DEFAULT_LOCAL_REVIEWER_MODEL = "google/gemma-4-12b-qat";
export const DEFAULT_LOCAL_REVIEWER_TEMPERATURE = 0.3;

export const LOCAL_REVIEWER_MODEL_PRESETS = [
  "google/gemma-4-12b-qat",
  "openai/gpt-oss-20b",
] as const;

export const REVIEW_POLICY_OPTIONS: ReadonlyArray<{
  value: ReviewPolicy;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    value: "every",
    label: "Every Step (Claude)",
    shortLabel: "EVERY",
    description: "Run Claude code review after every executed step.",
  },
  {
    value: "core-only",
    label: "Core Steps Only",
    shortLabel: "CORE-ONLY",
    description: "Review steps marked Core (or core files / final step); auto-pass lighter steps after verify.",
  },
  {
    value: "local-first",
    label: "Local-First (LM Studio → Claude)",
    shortLabel: "LOCAL-FIRST",
    description: "Screen with local LM Studio (CODE_PROMPT) first; escalate to Claude only on FAIL or connection error.",
  },
];

const VALID_POLICIES = new Set<ReviewPolicy>(["every", "core-only", "local-first"]);

export function normalizeReviewPolicy(raw: unknown): ReviewPolicy {
  if (typeof raw === "string") {
    const trimmed = raw.trim().toLowerCase() as ReviewPolicy;
    if (VALID_POLICIES.has(trimmed)) {
      return trimmed;
    }
  }
  return DEFAULT_REVIEW_POLICY;
}

export function clampLocalTemperature(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_LOCAL_REVIEWER_TEMPERATURE;
  const clamped = Math.max(0, Math.min(1, value));
  return Math.round(clamped * 100) / 100;
}

export function normalizeLocalEndpoint(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return DEFAULT_LOCAL_REVIEWER_ENDPOINT;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

const CORE_PATH_PATTERNS: RegExp[] = [
  /(?:^|\/)src-tauri\//i,
  /(?:^|\/)src\/store\//i,
  /(?:^|\/)src\/pi\//i,
  /(?:^|\/)src\/workflow\//i,
  /(?:^|\/)(?:auth|security|crypto|database|db|migration|schema|protocol|runtime|kernel|server|api)\b/i,
  /(?:^|\/)(?:Cargo\.toml|package\.json|tauri\.conf\.json|tsconfig\.json)$/i,
];

const NON_CORE_ONLY_PATTERN =
  /(?:\.(?:md|mdx|txt|css|scss|svg|png|jpg|jpeg|webp|json|yml|yaml|lock)$|(?:^|\/)(?:docs|README|CHANGELOG|LICENSE|styles|mock|fixtures)\b)/i;

const CORE_TEXT_KEYWORDS =
  /\b(?:core|architecture|protocol|security|auth|database|migration|state|store|backend|rust|tauri|runtime|retry|verify|concurrency|ipc|rpc)\b|核心|架構|狀態|協定|後端|安全/i;

export interface CoreStepAssessment {
  isCore: boolean;
  explicit: boolean;
  reason: string;
}

/**
 * Classifies whether a plan step is a core step under `core-only` policy.
 * Respects explicit `step.core` boolean first, then falls back to deterministic heuristics.
 */
export function assessCoreStep(
  step: Pick<PlanStep, "core" | "files" | "title" | "description">,
  stepIndex: number,
  totalSteps: number
): CoreStepAssessment {
  if (step.core === true) {
    return { isCore: true, explicit: true, reason: "Marked core" };
  }
  if (step.core === false) {
    return { isCore: false, explicit: true, reason: "Marked non-core" };
  }

  if (totalSteps > 0 && stepIndex === totalSteps - 1) {
    return { isCore: true, explicit: false, reason: "Final checkpoint step" };
  }

  if (step.files.some((file) => CORE_PATH_PATTERNS.some((rx) => rx.test(file)))) {
    return { isCore: true, explicit: false, reason: "Touches core runtime/state/config files" };
  }

  if (step.files.length > 0 && step.files.every((file) => NON_CORE_ONLY_PATTERN.test(file))) {
    return { isCore: false, explicit: false, reason: "Docs/styles/assets-only scope" };
  }

  if (CORE_TEXT_KEYWORDS.test(`${step.title} ${step.description}`)) {
    return { isCore: true, explicit: false, reason: "Core logic keyword in specification" };
  }

  return { isCore: false, explicit: false, reason: "Lightweight non-core step" };
}

export type StepReviewDispatchMode = "claude" | "local-first" | "skip";

export interface StepReviewDecision {
  mode: StepReviewDispatchMode;
  isCore: boolean;
  reason: string;
}

export function decideStepReviewMode(
  policy: ReviewPolicy,
  step: Pick<PlanStep, "core" | "files" | "title" | "description">,
  stepIndex: number,
  totalSteps: number
): StepReviewDecision {
  const assessment = assessCoreStep(step, stepIndex, totalSteps);

  if (policy === "local-first") {
    return {
      mode: "local-first",
      isCore: assessment.isCore,
      reason: "Local LM Studio preliminary review (escalates to Claude on FAIL)",
    };
  }

  if (policy === "core-only") {
    if (assessment.isCore) {
      return {
        mode: "claude",
        isCore: true,
        reason: `Core step (${assessment.reason})`,
      };
    }
    return {
      mode: "skip",
      isCore: false,
      reason: `Skipped under core-only (${assessment.reason})`,
    };
  }

  return {
    mode: "claude",
    isCore: assessment.isCore,
    reason: "Every step reviewed by Claude",
  };
}
