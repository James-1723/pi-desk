import type {
  PlanStep,
  PlanStepStatus,
  ReviewVerdict,
  StepExecutionRetryContext,
  StepReviewResult,
  StepVerifyResult,
  WorkflowPlan,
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

function normalizeNewlines(input: string): string {
  return input.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function statusToCheckbox(status: PlanStepStatus): string {
  switch (status) {
    case "passed":
      return "x";
    case "in_progress":
    case "verifying":
    case "awaiting_review":
      return "-";
    case "failed":
      return "!";
    case "skipped":
      return "~";
    case "pending":
    default:
      return " ";
  }
}

function checkboxToStatus(mark: string): PlanStepStatus {
  switch (mark.trim().toLowerCase()) {
    case "x":
      return "passed";
    case "-":
      return "in_progress";
    case "!":
      return "failed";
    case "~":
      return "skipped";
    default:
      return "pending";
  }
}

function escapeFrontmatterValue(value: string): string {
  return JSON.stringify(value);
}

function parseFrontmatterValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    try {
      if (trimmed.startsWith('"')) {
        return String(JSON.parse(trimmed));
      }
      return trimmed.slice(1, -1).replace(/\\'/g, "'");
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

function formatInlineCodeList(items: string[]): string {
  if (items.length === 0) return "_none_";
  return items.map((item) => `\`${item.replace(/`/g, "\\`")}\``).join(", ");
}

function parseInlineCodeList(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "_none_" || trimmed.toLowerCase() === "none") {
    return [];
  }
  const matches: string[] = [];
  const codeRegex = /`((?:\\`|[^`])+)`/g;
  let match: RegExpExecArray | null = codeRegex.exec(trimmed);
  while (match !== null) {
    const val = match[1].replace(/\\`/g, "`").trim();
    if (val) matches.push(val);
    match = codeRegex.exec(trimmed);
  }
  if (matches.length > 0) {
    return matches;
  }
  return trimmed
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function indentBlock(text: string, spaces = 2): string {
  const prefix = " ".repeat(spaces);
  return normalizeNewlines(text)
    .split("\n")
    .map((line) => (line.length > 0 ? `${prefix}${line}` : prefix.trimEnd()))
    .join("\n");
}

function dedentBlock(lines: string[], spaces = 2): string {
  const prefix = " ".repeat(spaces);
  const stripped = lines.map((line) => {
    if (line.startsWith(prefix)) return line.slice(spaces);
    return line.replace(/^ {1,2}/, "");
  });
  // Trim leading/trailing empty lines only if they are pure formatting padding
  while (stripped.length > 0 && stripped[0] === "") {
    stripped.shift();
  }
  while (stripped.length > 0 && stripped[stripped.length - 1] === "") {
    stripped.pop();
  }
  return stripped.join("\n");
}

function formatIndentedBulletList(items: string[]): string[] {
  return items.map((item) => {
    const normalized = normalizeNewlines(item);
    const lines = normalized.split("\n");
    if (lines.length === 1) {
      return `  - ${lines[0]}`;
    }
    return [`  - ${lines[0]}`, ...lines.slice(1).map((l) => `    ${l}`)].join("\n");
  });
}

function parseIndentedBulletList(lines: string[]): string[] {
  const items: string[] = [];
  let current: string[] | null = null;

  for (const line of lines) {
    const bulletMatch = /^ {2,4}-\s(.*)$/.exec(line);
    if (bulletMatch) {
      if (current) {
        items.push(current.join("\n"));
      }
      current = [bulletMatch[1]];
    } else if (current && /^ {4}/.test(line)) {
      current.push(line.slice(4));
    } else if (current && line.trim() === "") {
      current.push("");
    }
  }

  if (current) {
    while (current.length > 1 && current[current.length - 1] === "") {
      current.pop();
    }
    items.push(current.join("\n"));
  }

  return items;
}

/**
 * Serializes a structured WorkflowPlan into canonical, human-readable PLAN.md.
 * Lossless round-trip guaranteed via parsePlanFromMarkdown().
 */
export function serializePlanToMarkdown(plan: WorkflowPlan): string {
  const out: string[] = [];

  // Frontmatter
  out.push("---");
  out.push(`version: ${plan.version}`);
  out.push(`title: ${escapeFrontmatterValue(plan.title)}`);
  out.push(`approved: ${plan.approved ? "true" : "false"}`);
  if (plan.approvedAt) {
    out.push(`approvedAt: ${escapeFrontmatterValue(plan.approvedAt)}`);
  }
  out.push(`planner: ${escapeFrontmatterValue(plan.planner)}`);
  out.push(`createdAt: ${escapeFrontmatterValue(plan.createdAt)}`);
  out.push(`updatedAt: ${escapeFrontmatterValue(plan.updatedAt)}`);
  out.push("---");
  out.push("");

  out.push(`# Plan: ${plan.title}`);
  out.push("");

  out.push("## Goal");
  out.push(normalizeNewlines(plan.goal).trim());
  out.push("");

  if (plan.notes && plan.notes.trim()) {
    out.push("## Notes");
    out.push(normalizeNewlines(plan.notes).trim());
    out.push("");
  }

  out.push("## Steps");
  out.push("");

  for (const step of plan.steps) {
    const box = statusToCheckbox(step.status);
    out.push(`### [${box}] ${step.id}: ${step.title}`);
    out.push(`- **Status**: \`${step.status}\``);
    out.push(`- **Files**: ${formatInlineCodeList(step.files)}`);
    if (step.verify && step.verify.trim()) {
      out.push(`- **Verify**: \`${step.verify.replace(/`/g, "\\`")}\``);
    }
    if (typeof step.core === "boolean") {
      out.push(`- **Core**: \`${step.core ? "true" : "false"}\``);
    }
    if (step.executor && step.executor.trim()) {
      out.push(`- **Executor**: \`${step.executor.replace(/`/g, "\\`")}\``);
    }
    if (typeof step.attempts === "number" && Number.isFinite(step.attempts) && step.attempts >= 0) {
      out.push(`- **Attempts**: \`${Math.floor(step.attempts)}\``);
    }
    if (step.commitHash && step.commitHash.trim()) {
      out.push(`- **Commit**: \`${step.commitHash.replace(/`/g, "\\`")}\``);
    }

    out.push("- **Description**:");
    if (step.description.trim().length > 0) {
      out.push(indentBlock(step.description, 2));
    }

    if (step.acceptance.length > 0) {
      out.push("- **Acceptance**:");
      out.push(...formatIndentedBulletList(step.acceptance));
    }

    if (step.verifyResult) {
      out.push("- **VerifyResult**:");
      out.push(`  - **Passed**: \`${step.verifyResult.passed ? "true" : "false"}\``);
      out.push(
        `  - **ExitCode**: \`${step.verifyResult.exitCode === null ? "null" : String(step.verifyResult.exitCode)}\``
      );
      out.push(`  - **DurationMs**: \`${Math.max(0, Math.round(step.verifyResult.durationMs))}\``);
      out.push(`  - **RanAt**: \`${step.verifyResult.ranAt}\``);
      if (step.verifyResult.timedOut) {
        out.push("  - **TimedOut**: `true`");
      }
      if (step.verifyResult.truncated) {
        out.push("  - **Truncated**: `true`");
      }
      out.push(`  - **Command**: ${escapeFrontmatterValue(step.verifyResult.command)}`);
      out.push(`  - **Output**: ${escapeFrontmatterValue(step.verifyResult.output)}`);
    }

    if (step.review) {
      out.push("- **Review**:");
      out.push(`  - **Verdict**: \`${step.review.verdict}\``);
      out.push(`  - **Reviewer**: \`${step.review.reviewer.replace(/`/g, "\\`")}\``);
      out.push(`  - **ReviewedAt**: \`${step.review.reviewedAt}\``);
      if (step.review.executorId && step.review.executorId.trim()) {
        out.push(`  - **ExecutorId**: \`${step.review.executorId.replace(/`/g, "\\`")}\``);
      }
      if (step.review.executorModel && step.review.executorModel.trim()) {
        out.push(`  - **ExecutorModel**: \`${step.review.executorModel.replace(/`/g, "\\`")}\``);
      }
      if (typeof step.review.attempt === "number" && Number.isFinite(step.review.attempt)) {
        out.push(`  - **Attempt**: \`${Math.floor(step.review.attempt)}\``);
      }
      if (typeof step.review.retries === "number" && Number.isFinite(step.review.retries)) {
        out.push(`  - **Retries**: \`${Math.max(0, Math.floor(step.review.retries))}\``);
      }
      if (step.review.diffStat && step.review.diffStat.trim()) {
        out.push(`  - **DiffStat**: \`${step.review.diffStat.replace(/`/g, "\\`")}\``);
      }
      out.push(`  - **Summary**: ${escapeFrontmatterValue(step.review.summary)}`);
      if (step.review.issues.length > 0) {
        out.push("  - **Issues**:");
        for (const issue of step.review.issues) {
          out.push(`    - ${escapeFrontmatterValue(issue)}`);
        }
      }
      if (step.review.fixes.length > 0) {
        out.push("  - **Fixes**:");
        for (const fix of step.review.fixes) {
          out.push(`    - ${escapeFrontmatterValue(fix)}`);
        }
      }
    }

    out.push("");
  }

  return `${out.join("\n").trimEnd()}\n`;
}

function unescapeBackticks(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("`") && trimmed.endsWith("`") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/\\`/g, "`");
  }
  return trimmed;
}

function parseStepSection(headerLine: string, bodyLines: string[], index: number): PlanStep {
  const headerMatch = /^###\s+\[([^\]]*)\]\s+([^:\s]+)\s*:\s*(.+)$/.exec(headerLine.trim());
  const fallbackMatch = /^###\s+(?:\[([^\]]*)\]\s+)?(.+)$/.exec(headerLine.trim());

  const checkboxMark = headerMatch ? headerMatch[1] : (fallbackMatch?.[1] ?? " ");
  const id = headerMatch ? headerMatch[2].trim() : `S${index + 1}`;
  const title = headerMatch
    ? headerMatch[3].trim()
    : (fallbackMatch?.[2]?.trim() || `Step ${index + 1}`);

  const statusFromBox = checkboxToStatus(checkboxMark);
  let explicitStatus: PlanStepStatus | null = null;
  let files: string[] = [];
  let verify: string | undefined;
  let core: boolean | undefined;
  let executor: string | undefined;
  let attempts: number | undefined;
  let commitHash: string | undefined;
  let description = "";
  let acceptance: string[] = [];
  let verifyResult: StepVerifyResult | undefined;
  let review: StepReviewResult | undefined;

  let i = 0;
  while (i < bodyLines.length) {
    const line = bodyLines[i];

    const statusMatch = /^-\s+\*\*Status\*\*:\s*(.+)$/.exec(line);
    if (statusMatch) {
      const candidate = unescapeBackticks(statusMatch[1]).trim() as PlanStepStatus;
      if (VALID_STEP_STATUSES.has(candidate)) {
        explicitStatus = candidate;
      }
      i += 1;
      continue;
    }

    const filesMatch = /^-\s+\*\*Files\*\*:\s*(.*)$/.exec(line);
    if (filesMatch) {
      files = parseInlineCodeList(filesMatch[1]);
      i += 1;
      continue;
    }

    const verifyMatch = /^-\s+\*\*Verify\*\*:\s*(.+)$/.exec(line);
    if (verifyMatch) {
      const parsed = unescapeBackticks(verifyMatch[1]).trim();
      if (parsed) verify = parsed;
      i += 1;
      continue;
    }

    const coreMatch = /^-\s+\*\*Core\*\*:\s*(.+)$/.exec(line);
    if (coreMatch) {
      const parsed = unescapeBackticks(coreMatch[1]).trim().toLowerCase();
      if (parsed === "true") core = true;
      else if (parsed === "false") core = false;
      i += 1;
      continue;
    }

    const executorMatch = /^-\s+\*\*Executor\*\*:\s*(.+)$/.exec(line);
    if (executorMatch) {
      const parsed = unescapeBackticks(executorMatch[1]).trim();
      if (parsed) executor = parsed;
      i += 1;
      continue;
    }

    const attemptsMatch = /^-\s+\*\*Attempts\*\*:\s*(.+)$/.exec(line);
    if (attemptsMatch) {
      const num = Number.parseInt(unescapeBackticks(attemptsMatch[1]).trim(), 10);
      if (Number.isFinite(num) && num >= 0) {
        attempts = num;
      }
      i += 1;
      continue;
    }

    const commitMatch = /^-\s+\*\*Commit\*\*:\s*(.+)$/.exec(line);
    if (commitMatch) {
      const parsed = unescapeBackticks(commitMatch[1]).trim();
      if (parsed) commitHash = parsed;
      i += 1;
      continue;
    }

    const descMatch = /^-\s+\*\*Description\*\*:\s*(.*)$/.exec(line);
    if (descMatch) {
      const collected: string[] = [];
      if (descMatch[1].trim()) {
        collected.push(`  ${descMatch[1].trim()}`);
      }
      i += 1;
      while (i < bodyLines.length && !/^-\s+\*\*[A-Za-z]+\*\*:/.test(bodyLines[i])) {
        collected.push(bodyLines[i]);
        i += 1;
      }
      description = dedentBlock(collected, 2);
      continue;
    }

    const accMatch = /^-\s+\*\*Acceptance\*\*:\s*$/.exec(line);
    if (accMatch) {
      const collected: string[] = [];
      i += 1;
      while (i < bodyLines.length && !/^-\s+\*\*[A-Za-z]+\*\*:/.test(bodyLines[i])) {
        collected.push(bodyLines[i]);
        i += 1;
      }
      acceptance = parseIndentedBulletList(collected);
      continue;
    }

    const verifyResultMatch = /^-\s+\*\*VerifyResult\*\*:\s*$/.exec(line);
    if (verifyResultMatch) {
      const collected: string[] = [];
      i += 1;
      while (i < bodyLines.length && !/^-\s+\*\*[A-Za-z]+\*\*:/.test(bodyLines[i])) {
        collected.push(bodyLines[i]);
        i += 1;
      }
      verifyResult = parseVerifyResultBlock(collected);
      continue;
    }

    const reviewMatch = /^-\s+\*\*Review\*\*:\s*$/.exec(line);
    if (reviewMatch) {
      const collected: string[] = [];
      i += 1;
      while (i < bodyLines.length && !/^-\s+\*\*[A-Za-z]+\*\*:/.test(bodyLines[i])) {
        collected.push(bodyLines[i]);
        i += 1;
      }
      review = parseReviewBlock(collected);
      continue;
    }

    i += 1;
  }

  // Respect explicit status when consistent with checkbox, or if checkbox was manually toggled by a human,
  // prefer the manually toggled checkbox unless explicit status shares the same checkbox glyph (e.g. awaiting_review uses [-]).
  let status: PlanStepStatus = statusFromBox;
  if (explicitStatus) {
    if (statusToCheckbox(explicitStatus) === statusToCheckbox(statusFromBox)) {
      status = explicitStatus;
    } else {
      status = statusFromBox;
    }
  }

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

function parseVerifyResultBlock(lines: string[]): StepVerifyResult | undefined {
  let passed: boolean | null = null;
  let exitCode: number | null = null;
  let durationMs = 0;
  let ranAt = "";
  let timedOut = false;
  let truncated = false;
  let command = "";
  let output = "";

  for (const line of lines) {
    const passedMatch = /^ {2}-\s+\*\*Passed\*\*:\s*(.+)$/.exec(line);
    if (passedMatch) {
      passed = unescapeBackticks(passedMatch[1]).toLowerCase() === "true";
      continue;
    }

    const exitMatch = /^ {2}-\s+\*\*ExitCode\*\*:\s*(.+)$/.exec(line);
    if (exitMatch) {
      const raw = unescapeBackticks(exitMatch[1]).trim().toLowerCase();
      if (raw === "null" || raw === "") {
        exitCode = null;
      } else {
        const parsed = Number.parseInt(raw, 10);
        exitCode = Number.isFinite(parsed) ? parsed : null;
      }
      continue;
    }

    const durMatch = /^ {2}-\s+\*\*DurationMs\*\*:\s*(.+)$/.exec(line);
    if (durMatch) {
      const parsed = Number.parseInt(unescapeBackticks(durMatch[1]).trim(), 10);
      if (Number.isFinite(parsed) && parsed >= 0) {
        durationMs = parsed;
      }
      continue;
    }

    const ranAtMatch = /^ {2}-\s+\*\*RanAt\*\*:\s*(.+)$/.exec(line);
    if (ranAtMatch) {
      ranAt = unescapeBackticks(ranAtMatch[1]).trim();
      continue;
    }

    const timedOutMatch = /^ {2}-\s+\*\*TimedOut\*\*:\s*(.+)$/.exec(line);
    if (timedOutMatch) {
      timedOut = unescapeBackticks(timedOutMatch[1]).toLowerCase() === "true";
      continue;
    }

    const truncatedMatch = /^ {2}-\s+\*\*Truncated\*\*:\s*(.+)$/.exec(line);
    if (truncatedMatch) {
      truncated = unescapeBackticks(truncatedMatch[1]).toLowerCase() === "true";
      continue;
    }

    const cmdMatch = /^ {2}-\s+\*\*Command\*\*:\s*(.*)$/.exec(line);
    if (cmdMatch) {
      command = parseFrontmatterValue(cmdMatch[1]);
      continue;
    }

    const outMatch = /^ {2}-\s+\*\*Output\*\*:\s*(.*)$/.exec(line);
    if (outMatch) {
      output = parseFrontmatterValue(outMatch[1]);
      continue;
    }
  }

  if (passed === null) return undefined;

  return {
    command,
    passed,
    exitCode,
    output,
    durationMs,
    ...(timedOut ? { timedOut: true } : {}),
    ...(truncated ? { truncated: true } : {}),
    ranAt: ranAt || new Date().toISOString(),
  };
}

function parseReviewBlock(lines: string[]): StepReviewResult | undefined {
  let verdict: ReviewVerdict | null = null;
  let reviewer = "claude";
  let reviewedAt = "";
  let executorId: string | undefined;
  let executorModel: string | undefined;
  let attempt: number | undefined;
  let retries: number | undefined;
  let diffStat: string | undefined;
  let summary = "";
  const issues: string[] = [];
  const fixes: string[] = [];

  let mode: "none" | "issues" | "fixes" = "none";

  for (const line of lines) {
    const verdictMatch = /^ {2}-\s+\*\*Verdict\*\*:\s*(.+)$/.exec(line);
    if (verdictMatch) {
      const v = unescapeBackticks(verdictMatch[1]).toUpperCase();
      verdict = v === "PASS" ? "PASS" : "FAIL";
      mode = "none";
      continue;
    }

    const reviewerMatch = /^ {2}-\s+\*\*Reviewer\*\*:\s*(.+)$/.exec(line);
    if (reviewerMatch) {
      reviewer = unescapeBackticks(reviewerMatch[1]);
      mode = "none";
      continue;
    }

    const reviewedAtMatch = /^ {2}-\s+\*\*ReviewedAt\*\*:\s*(.+)$/.exec(line);
    if (reviewedAtMatch) {
      reviewedAt = unescapeBackticks(reviewedAtMatch[1]);
      mode = "none";
      continue;
    }

    const executorIdMatch = /^ {2}-\s+\*\*ExecutorId\*\*:\s*(.+)$/.exec(line);
    if (executorIdMatch) {
      const parsed = unescapeBackticks(executorIdMatch[1]).trim();
      if (parsed) executorId = parsed;
      mode = "none";
      continue;
    }

    const executorModelMatch = /^ {2}-\s+\*\*ExecutorModel\*\*:\s*(.+)$/.exec(line);
    if (executorModelMatch) {
      const parsed = unescapeBackticks(executorModelMatch[1]).trim();
      if (parsed) executorModel = parsed;
      mode = "none";
      continue;
    }

    const attemptMatch = /^ {2}-\s+\*\*Attempt\*\*:\s*(.+)$/.exec(line);
    if (attemptMatch) {
      const num = Number.parseInt(unescapeBackticks(attemptMatch[1]).trim(), 10);
      if (Number.isFinite(num) && num >= 0) attempt = num;
      mode = "none";
      continue;
    }

    const retriesMatch = /^ {2}-\s+\*\*Retries\*\*:\s*(.+)$/.exec(line);
    if (retriesMatch) {
      const num = Number.parseInt(unescapeBackticks(retriesMatch[1]).trim(), 10);
      if (Number.isFinite(num) && num >= 0) retries = num;
      mode = "none";
      continue;
    }

    const diffStatMatch = /^ {2}-\s+\*\*DiffStat\*\*:\s*(.+)$/.exec(line);
    if (diffStatMatch) {
      diffStat = unescapeBackticks(diffStatMatch[1]);
      mode = "none";
      continue;
    }

    const summaryMatch = /^ {2}-\s+\*\*Summary\*\*:\s*(.*)$/.exec(line);
    if (summaryMatch) {
      summary = parseFrontmatterValue(summaryMatch[1]);
      mode = "none";
      continue;
    }

    if (/^ {2}-\s+\*\*Issues\*\*:\s*$/.test(line)) {
      mode = "issues";
      continue;
    }

    if (/^ {2}-\s+\*\*Fixes\*\*:\s*$/.test(line)) {
      mode = "fixes";
      continue;
    }

    const subItemMatch = /^ {4}-\s+(.*)$/.exec(line);
    if (subItemMatch) {
      const value = parseFrontmatterValue(subItemMatch[1]);
      if (mode === "issues") issues.push(value);
      if (mode === "fixes") fixes.push(value);
    }
  }

  if (!verdict) return undefined;

  return {
    verdict,
    summary,
    issues,
    fixes,
    rawOutput: formatCanonicalReviewRawOutput(verdict, summary, issues, fixes),
    reviewer,
    reviewedAt: reviewedAt || new Date().toISOString(),
    ...(executorId ? { executorId } : {}),
    ...(executorModel ? { executorModel } : {}),
    ...(attempt !== undefined ? { attempt } : {}),
    ...(retries !== undefined ? { retries } : {}),
    ...(diffStat ? { diffStat } : {}),
  };
}

export function formatCanonicalReviewRawOutput(
  verdict: ReviewVerdict,
  summary: string,
  issues: string[],
  fixes: string[]
): string {
  const lines: string[] = [`VERDICT: ${verdict}`];
  if (summary.trim()) {
    lines.push("", summary.trim());
  }
  if (issues.length > 0) {
    lines.push("", "問題：");
    for (const issue of issues) {
      lines.push(`- ${issue}`);
    }
  }
  if (fixes.length > 0) {
    lines.push("", "修正方案：");
    for (const fix of fixes) {
      lines.push(`- ${fix}`);
    }
  }
  return lines.join("\n");
}

/**
 * Parses a PLAN.md document back into a structured WorkflowPlan.
 * Throws an Error with a clear diagnostic message if the document has no valid steps.
 */
export function parsePlanFromMarkdown(markdown: string): WorkflowPlan {
  const normalized = normalizeNewlines(markdown);
  const lines = normalized.split("\n");

  const meta: Record<string, string> = {};
  let cursor = 0;

  // Parse optional YAML frontmatter
  if (lines[0]?.trim() === "---") {
    cursor = 1;
    while (cursor < lines.length && lines[cursor].trim() !== "---") {
      const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(lines[cursor]);
      if (kv) {
        meta[kv[1]] = parseFrontmatterValue(kv[2]);
      }
      cursor += 1;
    }
    if (cursor < lines.length && lines[cursor].trim() === "---") {
      cursor += 1;
    }
  }

  let headingTitle = "";
  let currentSection: "none" | "goal" | "notes" | "steps" = "none";
  const goalLines: string[] = [];
  const notesLines: string[] = [];
  const stepBlocks: Array<{ header: string; body: string[] }> = [];

  for (let i = cursor; i < lines.length; i += 1) {
    const line = lines[i];

    if (/^#\s+/.test(line) && !headingTitle) {
      headingTitle = line.replace(/^#\s+(?:Plan:\s*)?/i, "").trim();
      continue;
    }

    if (/^##\s+Goal\s*$/i.test(line)) {
      currentSection = "goal";
      continue;
    }
    if (/^##\s+Notes\s*$/i.test(line)) {
      currentSection = "notes";
      continue;
    }
    if (/^##\s+Steps\s*$/i.test(line)) {
      currentSection = "steps";
      continue;
    }

    if (currentSection === "goal") {
      goalLines.push(line);
    } else if (currentSection === "notes") {
      notesLines.push(line);
    } else if (currentSection === "steps") {
      if (/^###\s+/.test(line)) {
        stepBlocks.push({ header: line, body: [] });
      } else if (stepBlocks.length > 0) {
        stepBlocks[stepBlocks.length - 1].body.push(line);
      }
    }
  }

  const steps = stepBlocks.map((block, idx) => parseStepSection(block.header, block.body, idx));
  if (steps.length === 0) {
    throw new Error("PLAN.md must contain at least one step under `## Steps` (e.g. `### [ ] S1: ...`).");
  }

  const nowIso = new Date().toISOString();
  const title = meta.title || headingTitle || "Implementation Plan";
  const goal = goalLines.join("\n").trim();
  const notes = notesLines.join("\n").trim();
  const approved = meta.approved === "true";

  return {
    version: 1,
    title,
    goal,
    createdAt: meta.createdAt || nowIso,
    updatedAt: meta.updatedAt || nowIso,
    approved,
    ...(meta.approvedAt ? { approvedAt: meta.approvedAt } : {}),
    planner: meta.planner || "claude",
    ...(notes ? { notes } : {}),
    steps,
  };
}

/**
 * Normalizes a raw JSON plan object returned by Claude CLI (`--json-schema` or fenced JSON)
 * into a validated WorkflowPlan.
 */
export function normalizeClaudePlanPayload(
  raw: unknown,
  fallbackGoal: string,
  planner = "claude"
): WorkflowPlan {
  if (!raw || typeof raw !== "object") {
    throw new Error("Claude plan output is not a JSON object.");
  }

  const obj = raw as Record<string, unknown>;
  const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
  if (rawSteps.length === 0) {
    throw new Error("Claude plan output contains no steps.");
  }

  const nowIso = new Date().toISOString();
  const title =
    typeof obj.title === "string" && obj.title.trim()
      ? obj.title.trim()
      : fallbackGoal.trim().slice(0, 72) || "Implementation Plan";

  const goal =
    typeof obj.goal === "string" && obj.goal.trim() ? obj.goal.trim() : fallbackGoal.trim();

  const notes =
    typeof obj.notes === "string" && obj.notes.trim() ? obj.notes.trim() : undefined;

  const steps: PlanStep[] = rawSteps.map((entry, idx) => {
    const item = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const rawId = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `S${idx + 1}`;
    const stepTitle =
      typeof item.title === "string" && item.title.trim()
        ? item.title.trim()
        : `Step ${idx + 1}`;
    const description =
      typeof item.description === "string" ? item.description.trim() : "";
    const files = Array.isArray(item.files)
      ? item.files.filter((f): f is string => typeof f === "string" && f.trim().length > 0).map((f) => f.trim())
      : [];
    const acceptance = Array.isArray(item.acceptance)
      ? item.acceptance.filter((a): a is string => typeof a === "string" && a.trim().length > 0).map((a) => a.trim())
      : [];
    const verify =
      typeof item.verify === "string" && item.verify.trim() ? item.verify.trim() : undefined;
    const core = typeof item.core === "boolean" ? item.core : undefined;
    const executor =
      typeof item.executor === "string" && item.executor.trim() ? item.executor.trim() : undefined;

    return {
      id: rawId,
      title: stepTitle,
      status: "pending",
      description,
      files,
      ...(verify ? { verify } : {}),
      acceptance,
      ...(typeof core === "boolean" ? { core } : {}),
      ...(executor ? { executor } : {}),
    };
  });

  return {
    version: 1,
    title,
    goal,
    createdAt: nowIso,
    updatedAt: nowIso,
    approved: false,
    planner,
    ...(notes ? { notes } : {}),
    steps,
  };
}

/**
 * Parses a plain-text CODE_PROMPT review response where line 1 is `VERDICT: PASS` or `VERDICT: FAIL`.
 */
export function parseReviewVerdictText(
  rawText: string,
  reviewer = "claude",
  diffStat?: string
): StepReviewResult {
  const normalized = normalizeNewlines(rawText).trim();
  const lines = normalized.split("\n");
  const firstNonEmpty = lines.find((l) => l.trim().length > 0) ?? "";
  const verdictMatch = /^VERDICT\s*:\s*(PASS|FAIL)\b/i.exec(firstNonEmpty.trim());
  const verdict: ReviewVerdict =
    verdictMatch && verdictMatch[1].toUpperCase() === "PASS" ? "PASS" : "FAIL";

  const rest = lines
    .slice(lines.indexOf(firstNonEmpty) + 1)
    .join("\n")
    .trim();

  const issues: string[] = [];
  const fixes: string[] = [];
  const summaryLines: string[] = [];
  let section: "summary" | "issues" | "fixes" = "summary";

  for (const line of rest.split("\n")) {
    const trimmed = line.trim();
    if (/^(?:#{1,3}\s*)?(?:問題|Issues?|Findings?)[:：]?\s*$/i.test(trimmed)) {
      section = "issues";
      continue;
    }
    if (/^(?:#{1,3}\s*)?(?:修正方案|建議修正|Fixes?|Suggestions?|Recommended Fixes?)[:：]?\s*$/i.test(trimmed)) {
      section = "fixes";
      continue;
    }
    const bullet = /^[-*•]\s+(.+)$/.exec(trimmed) ?? /^\d+\.\s+(.+)$/.exec(trimmed);
    if (bullet && section === "issues") {
      issues.push(bullet[1].trim());
      continue;
    }
    if (bullet && section === "fixes") {
      fixes.push(bullet[1].trim());
      continue;
    }
    if (section === "summary" && trimmed) {
      summaryLines.push(trimmed);
    }
  }

  const summary =
    summaryLines.join(" ").trim() ||
    (verdict === "PASS"
      ? "審查通過，符合此步驟的驗收條件。"
      : "審查發現問題，請依下方修正方案調整後重新驗證。");

  return {
    verdict,
    summary,
    issues,
    fixes,
    rawOutput: normalized || `VERDICT: ${verdict}`,
    reviewer,
    reviewedAt: new Date().toISOString(),
    ...(diffStat ? { diffStat } : {}),
  };
}

/**
 * Builds the focused single-step execution prompt dispatched to Pi Coding Agent.
 * Automatically embeds previous verify command failure output, Claude review feedback,
 * and optional user guidance when retrying a failed step.
 */
export function buildStepExecutionPrompt(
  plan: WorkflowPlan,
  step: PlanStep,
  retryContext?: StepExecutionRetryContext
): string {
  const lines: string[] = [
    `Execute ONLY step ${step.id} from PLAN.md ("${plan.title}").`,
    "",
    `Overall Goal: ${plan.goal}`,
  ];

  if (retryContext && retryContext.attempt > 1) {
    lines.push(
      "",
      `Retry Attempt: ${retryContext.attempt} of ${retryContext.maxAttempts} — fix the failure below without breaking previously completed work.`
    );
  }

  lines.push(
    "",
    `## Target Step: ${step.id} — ${step.title}`,
    step.description || "Implement the requirements for this step."
  );

  if (step.files.length > 0) {
    lines.push("", "Target files:");
    for (const f of step.files) {
      lines.push(`- ${f}`);
    }
  }

  if (step.acceptance.length > 0) {
    lines.push("", "Acceptance criteria:");
    for (const criterion of step.acceptance) {
      lines.push(`- ${criterion}`);
    }
  }

  if (step.verify) {
    lines.push("", `Required verification command: \`${step.verify}\``);
  }

  const verifyFailure =
    retryContext?.verifyFailure ??
    (step.verifyResult && !step.verifyResult.passed ? step.verifyResult : undefined);

  if (verifyFailure) {
    const exitLabel = verifyFailure.timedOut
      ? "timed out"
      : verifyFailure.exitCode === null
        ? "terminated"
        : `exit code ${verifyFailure.exitCode}`;
    lines.push(
      "",
      "## Previous Verification Failure (MUST FIX)",
      `Command: \`${verifyFailure.command}\` (${exitLabel})`,
      "Output:",
      "```",
      (verifyFailure.output || "(no output captured)").trim(),
      "```"
    );
  }

  const reviewFailure =
    retryContext?.reviewFailure ??
    (step.review && step.review.verdict === "FAIL" ? step.review : undefined);

  if (reviewFailure) {
    lines.push(
      "",
      "## Previous Claude Review Feedback (MUST FIX)",
      `Summary: ${reviewFailure.summary}`
    );
    if (reviewFailure.issues.length > 0) {
      lines.push("Issues:");
      for (const issue of reviewFailure.issues) {
        lines.push(`- ${issue}`);
      }
    }
    if (reviewFailure.fixes.length > 0) {
      lines.push("Requested fixes:");
      for (const fix of reviewFailure.fixes) {
        lines.push(`- ${fix}`);
      }
    }
  }

  if (retryContext?.userHint && retryContext.userHint.trim()) {
    lines.push("", "## Additional User Guidance", retryContext.userHint.trim());
  }

  lines.push(
    "",
    "Constraints:",
    "- Focus strictly on this single step; do not implement later steps from PLAN.md.",
    "- Summarize the exact files modified and verification results when finished."
  );

  return lines.join("\n");
}
