import assert from "node:assert/strict";
import test from "node:test";
import type { PiModel } from "../src/pi/protocol.ts";
import {
  ACTIVE_PI_EXECUTOR_ID,
  createUniqueExecutorId,
  DEFAULT_WORKFLOW_EXECUTORS,
  normalizeExecutorList,
  resolveStepExecutor,
  slugifyExecutorId,
} from "../src/workflow/executors.ts";

const SAMPLE_PI_MODEL: PiModel = {
  id: "claude-sonnet-4-20250514",
  name: "Claude Sonnet 4",
  api: "anthropic-messages",
  provider: "anthropic",
  reasoning: true,
  input: ["text"],
  contextWindow: 200_000,
  maxTokens: 16_384,
};

test("normalizeExecutorList always keeps pi-active built-in and deduplicates entries", () => {
  const normalized = normalizeExecutorList([
    { id: "pi-active", label: "Attempted override", provider: "foo", modelId: "bar" },
    { id: "local-qwen", label: "Local Qwen", provider: "lmstudio", modelId: "qwen/qwen2.5-coder", thinkingLevel: "off" },
    { id: "local-qwen", label: "Duplicate ignored", provider: "lmstudio", modelId: "other" },
    { id: "", label: "Missing ID" },
  ]);

  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].id, ACTIVE_PI_EXECUTOR_ID);
  assert.equal(normalized[0].provider, "");
  assert.equal(normalized[1].id, "local-qwen");
  assert.equal(normalized[1].thinkingLevel, "off");
});

test("resolveStepExecutor handles step profile, provider/modelId shorthand, default, and active fallback", () => {
  const executors = DEFAULT_WORKFLOW_EXECUTORS;

  // 1. Explicit registered executor on step
  const r1 = resolveStepExecutor(
    { executor: "lmstudio-gemma-4" },
    executors,
    ACTIVE_PI_EXECUTOR_ID,
    SAMPLE_PI_MODEL
  );
  assert.equal(r1.source, "step");
  assert.deepEqual(r1.explicitModelSpec, {
    provider: "lmstudio",
    modelId: "google/gemma-4-12b-qat",
  });
  assert.equal(r1.displayModel, "lmstudio/google/gemma-4-12b-qat");

  // 2. Direct provider/modelId shorthand hand-edited in PLAN.md
  const r2 = resolveStepExecutor(
    { executor: "lmstudio/openai/gpt-oss-20b" },
    executors,
    ACTIVE_PI_EXECUTOR_ID,
    SAMPLE_PI_MODEL
  );
  assert.equal(r2.source, "step");
  assert.deepEqual(r2.explicitModelSpec, {
    provider: "lmstudio",
    modelId: "openai/gpt-oss-20b",
  });

  // 3. Step unset -> uses default executor
  const r3 = resolveStepExecutor({}, executors, "pi-gpt-5-4", SAMPLE_PI_MODEL);
  assert.equal(r3.source, "default");
  assert.deepEqual(r3.explicitModelSpec, { provider: "openai", modelId: "gpt-5.4" });

  // 4. Default is active Pi model -> follows currentPiModel with no explicit switch
  const r4 = resolveStepExecutor({}, executors, ACTIVE_PI_EXECUTOR_ID, SAMPLE_PI_MODEL);
  assert.equal(r4.source, "default");
  assert.equal(r4.explicitModelSpec, null);
  assert.equal(r4.displayModel, "anthropic/claude-sonnet-4-20250514");
});

test("slugifyExecutorId and createUniqueExecutorId produce clean unique slugs", () => {
  assert.equal(slugifyExecutorId("LM Studio · Gemma 4 12B"), "lm-studio-gemma-4-12b");
  const id1 = createUniqueExecutorId("Claude Sonnet 4", DEFAULT_WORKFLOW_EXECUTORS);
  assert.equal(id1, "claude-sonnet-4");
  const id2 = createUniqueExecutorId("LM Studio Gemma 4", [
    ...DEFAULT_WORKFLOW_EXECUTORS,
    { id: "lm-studio-gemma-4", label: "Existing", provider: "lmstudio", modelId: "a" },
  ]);
  assert.equal(id2, "lm-studio-gemma-4-2");
});
