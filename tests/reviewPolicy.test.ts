import assert from "node:assert/strict";
import test from "node:test";
import {
  assessCoreStep,
  clampLocalTemperature,
  decideStepReviewMode,
  DEFAULT_LOCAL_REVIEWER_ENDPOINT,
  DEFAULT_LOCAL_REVIEWER_TEMPERATURE,
  DEFAULT_REVIEW_POLICY,
  normalizeLocalEndpoint,
  normalizeReviewPolicy,
} from "../src/workflow/reviewPolicy.ts";

test("normalizeReviewPolicy, clampLocalTemperature, and normalizeLocalEndpoint sanitize values", () => {
  assert.equal(normalizeReviewPolicy("every"), "every");
  assert.equal(normalizeReviewPolicy("CORE-ONLY"), "core-only");
  assert.equal(normalizeReviewPolicy(" local-first "), "local-first");
  assert.equal(normalizeReviewPolicy("unknown"), DEFAULT_REVIEW_POLICY);
  assert.equal(normalizeReviewPolicy(null), DEFAULT_REVIEW_POLICY);

  assert.equal(clampLocalTemperature(0.3), 0.3);
  assert.equal(clampLocalTemperature(-1), 0);
  assert.equal(clampLocalTemperature(2.5), 1);
  assert.equal(clampLocalTemperature(Number.NaN), DEFAULT_LOCAL_REVIEWER_TEMPERATURE);

  assert.equal(normalizeLocalEndpoint(""), DEFAULT_LOCAL_REVIEWER_ENDPOINT);
  assert.equal(
    normalizeLocalEndpoint("localhost:1234/v1/chat/completions"),
    "http://localhost:1234/v1/chat/completions"
  );
  assert.equal(
    normalizeLocalEndpoint("https://example.local/v1/chat/completions"),
    "https://example.local/v1/chat/completions"
  );
});

test("assessCoreStep respects explicit core flags and falls back to path/final-step heuristics", () => {
  // Explicit true/false always win (even on final step or docs-only files)
  assert.equal(
    assessCoreStep(
      { core: false, files: ["src-tauri/src/claude.rs"], title: "Core backend", description: "" },
      2,
      3
    ).isCore,
    false
  );
  assert.equal(
    assessCoreStep(
      { core: true, files: ["README.md"], title: "Update docs", description: "" },
      0,
      3
    ).isCore,
    true
  );

  // Heuristic: touches src-tauri / src/store -> core
  assert.equal(
    assessCoreStep(
      { files: ["src/store/useWorkflowStore.ts"], title: "Wire store", description: "" },
      0,
      3
    ).isCore,
    true
  );

  // Heuristic: docs/styles-only non-final step -> non-core
  assert.equal(
    assessCoreStep(
      { files: ["README.md", "src/styles/index.css"], title: "Polish copy", description: "Update README text" },
      1,
      3
    ).isCore,
    false
  );

  // Heuristic: final checkpoint step without explicit flag -> core
  assert.equal(
    assessCoreStep(
      { files: ["README.md"], title: "Update README", description: "" },
      2,
      3
    ).isCore,
    true
  );
});

test("decideStepReviewMode maps every, core-only, and local-first correctly", () => {
  const lightStep = {
    core: false,
    files: ["README.md"],
    title: "Update docs",
    description: "Document shortcuts",
  };
  const coreStep = {
    core: true,
    files: ["src/store/useWorkflowStore.ts"],
    title: "Update store",
    description: "Add resume",
  };

  assert.equal(decideStepReviewMode("every", lightStep, 0, 2).mode, "claude");
  assert.equal(decideStepReviewMode("every", coreStep, 1, 2).mode, "claude");

  assert.equal(decideStepReviewMode("core-only", lightStep, 0, 2).mode, "skip");
  assert.equal(decideStepReviewMode("core-only", coreStep, 1, 2).mode, "claude");

  assert.equal(decideStepReviewMode("local-first", lightStep, 0, 2).mode, "local-first");
  assert.equal(decideStepReviewMode("local-first", coreStep, 1, 2).mode, "local-first");
});
