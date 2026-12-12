import type { PiModel, ThinkingLevel } from "../pi/protocol";
import type { PlanStep, WorkflowExecutorProfile } from "./types";

export const ACTIVE_PI_EXECUTOR_ID = "pi-active";

export const DEFAULT_WORKFLOW_EXECUTORS: WorkflowExecutorProfile[] = [
  {
    id: ACTIVE_PI_EXECUTOR_ID,
    label: "Active Pi Model",
    provider: "",
    modelId: "",
    builtIn: true,
    notes: "Use whichever model is currently active in Pi without switching.",
  },
  {
    id: "lmstudio-gemma-4",
    label: "LM Studio · Gemma 4 12B",
    provider: "lmstudio",
    modelId: "google/gemma-4-12b-qat",
    thinkingLevel: "off",
    notes: "Local model registered via ~/.pi/agent/models.json (http://localhost:1234/v1).",
  },
  {
    id: "pi-claude-sonnet",
    label: "Claude Sonnet 4",
    provider: "anthropic",
    modelId: "claude-sonnet-4-20250514",
    notes: "Balanced coding executor for complex refactoring and review fixes.",
  },
  {
    id: "pi-gpt-5-4",
    label: "GPT-5.4",
    provider: "openai",
    modelId: "gpt-5.4",
    notes: "General-purpose OpenAI executor.",
  },
];

const VALID_THINKING_LEVELS = new Set<ThinkingLevel>([
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);

export function slugifyExecutorId(label: string, fallback = "custom-executor"): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || fallback;
}

export function createUniqueExecutorId(
  baseLabel: string,
  existing: WorkflowExecutorProfile[]
): string {
  const base = slugifyExecutorId(baseLabel);
  const existingIds = new Set(existing.map((e) => e.id));
  if (!existingIds.has(base)) return base;
  let suffix = 2;
  while (existingIds.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

export function normalizeExecutorList(raw: unknown): WorkflowExecutorProfile[] {
  const activeBuiltIn = DEFAULT_WORKFLOW_EXECUTORS[0];
  if (!Array.isArray(raw)) {
    return DEFAULT_WORKFLOW_EXECUTORS.map((item) => ({ ...item }));
  }

  const seen = new Set<string>([ACTIVE_PI_EXECUTOR_ID]);
  const normalized: WorkflowExecutorProfile[] = [{ ...activeBuiltIn }];

  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const id = typeof obj.id === "string" ? obj.id.trim() : "";
    if (!id || id === ACTIVE_PI_EXECUTOR_ID || seen.has(id)) continue;

    const label = typeof obj.label === "string" && obj.label.trim() ? obj.label.trim() : id;
    const provider = typeof obj.provider === "string" ? obj.provider.trim() : "";
    const modelId = typeof obj.modelId === "string" ? obj.modelId.trim() : "";
    const thinkingRaw =
      typeof obj.thinkingLevel === "string" ? (obj.thinkingLevel.trim() as ThinkingLevel) : undefined;
    const thinkingLevel =
      thinkingRaw && VALID_THINKING_LEVELS.has(thinkingRaw) ? thinkingRaw : undefined;
    const notes = typeof obj.notes === "string" && obj.notes.trim() ? obj.notes.trim() : undefined;

    seen.add(id);
    normalized.push({
      id,
      label,
      provider,
      modelId,
      ...(thinkingLevel ? { thinkingLevel } : {}),
      ...(notes ? { notes } : {}),
    });
  }

  return normalized;
}

export interface ResolvedStepExecutor {
  profile: WorkflowExecutorProfile;
  source: "step" | "default" | "fallback";
  explicitModelSpec: { provider: string; modelId: string } | null;
  displayModel: string;
}

export function formatModelDescriptor(model: PiModel | null | undefined): string {
  if (!model) return "active-pi-model";
  return `${model.provider}/${model.id}`;
}

/**
 * Resolves which executor profile should run a given PlanStep.
 * Supports explicit step executor IDs, "provider/modelId" shorthand written directly in PLAN.md,
 * workspace default executor, and built-in active-Pi fallback.
 */
export function resolveStepExecutor(
  step: Pick<PlanStep, "executor">,
  executors: WorkflowExecutorProfile[],
  defaultExecutorId: string,
  currentPiModel?: PiModel | null
): ResolvedStepExecutor {
  const byId = new Map(executors.map((e) => [e.id, e]));
  const activeFallback = byId.get(ACTIVE_PI_EXECUTOR_ID) ?? DEFAULT_WORKFLOW_EXECUTORS[0];

  const rawStepExec = step.executor?.trim();
  if (rawStepExec) {
    const matched = byId.get(rawStepExec);
    if (matched) {
      const hasExplicit = Boolean(matched.provider && matched.modelId);
      return {
        profile: matched,
        source: "step",
        explicitModelSpec: hasExplicit
          ? { provider: matched.provider, modelId: matched.modelId }
          : null,
        displayModel: hasExplicit
          ? `${matched.provider}/${matched.modelId}`
          : formatModelDescriptor(currentPiModel),
      };
    }

    // Support direct "provider/modelId" shorthand hand-edited in PLAN.md
    const slashIdx = rawStepExec.indexOf("/");
    if (slashIdx > 0 && slashIdx < rawStepExec.length - 1) {
      const provider = rawStepExec.slice(0, slashIdx).trim();
      const modelId = rawStepExec.slice(slashIdx + 1).trim();
      const adhocProfile: WorkflowExecutorProfile = {
        id: rawStepExec,
        label: rawStepExec,
        provider,
        modelId,
      };
      return {
        profile: adhocProfile,
        source: "step",
        explicitModelSpec: { provider, modelId },
        displayModel: `${provider}/${modelId}`,
      };
    }
  }

  const defaultExec = byId.get(defaultExecutorId);
  if (defaultExec) {
    const hasExplicit = Boolean(defaultExec.provider && defaultExec.modelId);
    return {
      profile: defaultExec,
      source: "default",
      explicitModelSpec: hasExplicit
        ? { provider: defaultExec.provider, modelId: defaultExec.modelId }
        : null,
      displayModel: hasExplicit
        ? `${defaultExec.provider}/${defaultExec.modelId}`
        : formatModelDescriptor(currentPiModel),
    };
  }

  return {
    profile: activeFallback,
    source: "fallback",
    explicitModelSpec: null,
    displayModel: formatModelDescriptor(currentPiModel),
  };
}
