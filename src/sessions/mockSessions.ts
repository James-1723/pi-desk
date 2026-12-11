import type {
  AgentMessage,
  AssistantMessage,
  PiModel,
  SessionDetailPayload,
  SessionEntry,
  SessionListPayload,
  SessionScope,
  SessionSummary,
  SessionTreeNode,
  Usage,
} from "../pi/protocol";
import { buildBranchView } from "../utils/sessionNormalize";

export interface MockSessionRecord {
  summary: SessionSummary;
  parentSession: string | null;
  entries: SessionEntry[];
  tree: SessionTreeNode[];
  leafId: string | null;
  messages: AgentMessage[];
  modelProvider: string | null;
  modelId: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  contextTokens: number;
  totalCost: number;
}

const OTHER_REPO_CWD = "/Users/bauhaus/workspace/pi-mono";
const seededCwds = new Set<string>();
const registry = new Map<string, MockSessionRecord>();

export function encodeMockSessionDir(cwd: string): string {
  let s = cwd.trim();
  if (s.length > 1) {
    s = s.replace(/[/\\]+$/, "");
    if (!s) s = "/";
  }
  s = s.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-");
  return `--${s}--`;
}

export function buildMockSessionFilePath(cwd: string, sessionId: string, createdAtMs: number): string {
  const isoSlug = new Date(createdAtMs)
    .toISOString()
    .replace(/[:.]/g, "-");
  return `~/.pi/agent/sessions/${encodeMockSessionDir(cwd)}/${isoSlug}_${sessionId}.jsonl`;
}

function makeMockUsage(input: number, output: number, cacheRead = 0): Usage {
  const costIn = (input / 1_000_000) * 3;
  const costOut = (output / 1_000_000) * 15;
  const costCache = (cacheRead / 1_000_000) * 0.3;
  return {
    input,
    output,
    cacheRead,
    cacheWrite: 0,
    totalTokens: input + output + cacheRead,
    cost: {
      input: costIn,
      output: costOut,
      cacheRead: costCache,
      cacheWrite: 0,
      total: costIn + costOut + costCache,
    },
  };
}

function collapsePreview(raw: string): string | null {
  const collapsed = raw.replace(/\s+/g, " ").trim();
  if (!collapsed) return null;
  return collapsed.length <= 140 ? collapsed : `${collapsed.slice(0, 139).trimEnd()}…`;
}

function extractEntryMessageText(msg: AgentMessage): string {
  if (!("content" in msg)) return "";
  const content = msg.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return (content as unknown[])
      .filter((c): c is { type: "text"; text: string } => {
        return (
          Boolean(c) &&
          typeof c === "object" &&
          (c as { type?: unknown }).type === "text" &&
          typeof (c as { text?: unknown }).text === "string"
        );
      })
      .map((c) => c.text)
      .join(" ");
  }
  return "";
}

function countTreeLeaves(nodes: SessionTreeNode[]): number {
  let count = 0;
  for (const n of nodes) {
    if (n.children.length === 0) count += 1;
    else count += countTreeLeaves(n.children);
  }
  return count;
}

function buildTreeFromEntries(
  entries: SessionEntry[],
  labelsById: Map<string, { label: string; timestamp?: string }>
): SessionTreeNode[] {
  if (entries.length === 0) return [];
  const nodeById = new Map<string, SessionTreeNode>();
  const roots: SessionTreeNode[] = [];

  for (const entry of entries) {
    const lbl = labelsById.get(entry.id);
    nodeById.set(entry.id, {
      entry,
      children: [],
      ...(lbl ? { label: lbl.label, labelTimestamp: lbl.timestamp } : {}),
    });
  }

  for (const entry of entries) {
    const node = nodeById.get(entry.id);
    if (!node) continue;
    if (entry.parentId && entry.parentId !== entry.id) {
      const parent = nodeById.get(entry.parentId);
      if (parent) {
        parent.children.push(node);
        continue;
      }
    }
    roots.push(node);
  }

  return roots;
}

function buildRecordFromEntries(params: {
  id: string;
  cwd: string;
  filePath: string;
  createdAtMs: number;
  entries: SessionEntry[];
  labels?: Array<{ targetId: string; label: string; timestamp?: string }>;
  parentSession?: string | null;
  contextTokens?: number;
}): MockSessionRecord {
  const { id, cwd, filePath, createdAtMs, entries, labels = [], parentSession = null } = params;
  const labelsMap = new Map<string, { label: string; timestamp?: string }>();
  for (const l of labels) {
    labelsMap.set(l.targetId, { label: l.label, timestamp: l.timestamp });
  }

  let name: string | null = null;
  let firstUserMessage: string | null = null;
  let lastMessagePreview: string | null = null;
  let userMessageCount = 0;
  let assistantMessageCount = 0;
  let toolCallCount = 0;
  let model: string | null = null;
  let provider: string | null = null;
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let totalTokens = 0;
  let totalCost = 0;
  let updatedAt = createdAtMs;
  const searchSnippets: string[] = [];

  for (const entry of entries) {
    const entryMs = Date.parse(entry.timestamp);
    if (Number.isFinite(entryMs) && entryMs > updatedAt) {
      updatedAt = entryMs;
    }

    if (entry.type === "session_info" && "name" in entry && typeof entry.name === "string") {
      const trimmed = entry.name.trim();
      if (trimmed) {
        name = trimmed;
        searchSnippets.push(trimmed);
      }
    } else if (entry.type === "model_change" && "modelId" in entry) {
      if (typeof entry.provider === "string") provider = entry.provider;
      if (typeof entry.modelId === "string") model = entry.modelId;
    } else if (
      (entry.type === "compaction" || entry.type === "branch_summary") &&
      "summary" in entry &&
      typeof entry.summary === "string"
    ) {
      searchSnippets.push(entry.summary);
    } else if (entry.type === "message" && "message" in entry && entry.message) {
      const msg = entry.message as AgentMessage;
      if (typeof msg.timestamp === "number" && msg.timestamp > updatedAt) {
        updatedAt = msg.timestamp;
      }
      if (msg.role === "user") {
        userMessageCount += 1;
        const txt = extractEntryMessageText(msg);
        const prev = collapsePreview(txt);
        if (prev) {
          if (!firstUserMessage) firstUserMessage = prev;
          lastMessagePreview = prev;
        }
        searchSnippets.push(txt);
      } else if (msg.role === "assistant") {
        assistantMessageCount += 1;
        const aMsg = msg as AssistantMessage;
        if (aMsg.provider) provider = aMsg.provider;
        if (aMsg.model) model = aMsg.model;
        if (aMsg.usage) {
          inputTokens += aMsg.usage.input ?? 0;
          outputTokens += aMsg.usage.output ?? 0;
          cacheReadTokens += aMsg.usage.cacheRead ?? 0;
          totalTokens += aMsg.usage.totalTokens ?? 0;
          totalCost += aMsg.usage.cost?.total ?? 0;
        }
        for (const blk of aMsg.content) {
          if (blk.type === "toolCall") toolCallCount += 1;
        }
        const txt = extractEntryMessageText(msg);
        const prev = collapsePreview(txt);
        if (prev) lastMessagePreview = prev;
        searchSnippets.push(txt);
      }
    }
  }

  for (const l of labels) {
    searchSnippets.push(l.label);
  }

  const tree = buildTreeFromEntries(entries, labelsMap);
  const leafId = entries.length > 0 ? entries[entries.length - 1].id : null;
  const branchCount = entries.length === 0 ? 0 : Math.max(1, countTreeLeaves(tree));

  const leafView = buildBranchView(entries, leafId);
  const branchMessages: AgentMessage[] = [];
  for (const entry of entries) {
    if (leafView.pathEntryIds.includes(entry.id) && entry.type === "message" && "message" in entry) {
      branchMessages.push(entry.message as AgentMessage);
    }
  }

  const fileName = filePath.split("/").pop() || `${id}.jsonl`;
  const searchText = [name ?? "", id, cwd, model ?? "", ...searchSnippets]
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .slice(0, 4096);

  const summary: SessionSummary = {
    id,
    filePath,
    fileName,
    cwd,
    name,
    firstUserMessage,
    lastMessagePreview,
    searchText,
    createdAt: new Date(createdAtMs).toISOString(),
    updatedAt,
    messageCount: userMessageCount + assistantMessageCount,
    userMessageCount,
    assistantMessageCount,
    toolCallCount,
    entryCount: entries.length,
    branchCount,
    model,
    provider,
    totalTokens,
    totalCost: Math.round(totalCost * 10_000) / 10_000,
    sizeBytes: Math.max(1024, entries.length * 420),
    version: 3,
  };

  return {
    summary,
    parentSession,
    entries,
    tree,
    leafId,
    messages: branchMessages,
    modelProvider: provider,
    modelId: model,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    contextTokens: params.contextTokens ?? Math.min(200_000, totalTokens),
    totalCost: summary.totalCost,
  };
}

function buildVogueSessionRecord(cwd: string, now: number): MockSessionRecord {
  const id = "sess-vogue-tokens-02";
  const t0 = now - 3 * 3_600_000;
  const iso = (offsetMs: number) => new Date(t0 + offsetMs).toISOString();
  const filePath = buildMockSessionFilePath(cwd, id, t0);

  const cssPatch = `--- a/src/styles/index.css
+++ b/src/styles/index.css
@@ -40,8 +40,8 @@
   --surface-elevated: #FAF8F5;
   --ink: #0C0C0C;
   --ink-soft: rgba(12, 12, 12, 0.72);
-  --ink-muted: rgba(12, 12, 12, 0.45);
+  --ink-muted: rgba(12, 12, 12, 0.60);
   --accent: #B91C1C;
   --accent-ink: #FAF8F5;`;

  const entries: SessionEntry[] = [
    {
      type: "session_info",
      id: "vg_info",
      parentId: null,
      timestamp: iso(0),
      name: "vogue-editorial-theme",
    },
    {
      type: "model_change",
      id: "vg_model",
      parentId: "vg_info",
      timestamp: iso(500),
      provider: "anthropic",
      modelId: "claude-sonnet-4-20250514",
    },
    {
      type: "message",
      id: "vg_u1",
      parentId: "vg_model",
      timestamp: iso(1_000),
      message: {
        role: "user",
        content:
          "Design the Vogue Editorial theme tokens: Ivory paper (`#FAF8F5`), Jet ink (`#0C0C0C`), Crimson accent (`#B91C1C`), Bodoni Moda serif, and 1px hairline rules.",
        timestamp: t0 + 1_000,
      },
    },
    {
      type: "message",
      id: "vg_a1",
      parentId: "vg_u1",
      timestamp: iso(12_000),
      message: {
        role: "assistant",
        provider: "anthropic",
        model: "claude-sonnet-4-20250514",
        usage: makeMockUsage(18_400, 920, 6_000),
        stopReason: "toolUse",
        timestamp: t0 + 12_000,
        durationMs: 1_840,
        content: [
          {
            type: "text",
            text: "Inspecting `src/styles/index.css` to map the 3-hue Vogue Editorial semantic token set:\n\n| Token | Value | Role |\n|---|---|---|\n| `--surface` | `#FAF8F5` | Warm Ivory paper |\n| `--ink` | `#0C0C0C` | Primary Jet ink |\n| `--accent` | `#B91C1C` | Editorial Crimson |",
          },
          {
            type: "toolCall",
            id: "call_vg_read_1",
            name: "read",
            arguments: { path: "src/styles/index.css", offset: 32, limit: 35 },
          },
        ],
      },
    },
    {
      type: "message",
      id: "vg_tr1",
      parentId: "vg_a1",
      timestamp: iso(13_000),
      message: {
        role: "toolResult",
        toolCallId: "call_vg_read_1",
        toolName: "read",
        content: [
          {
            type: "text",
            text: "37:   --surface: #FAF8F5;\n41:   --ink: #0C0C0C;\n43:   --ink-muted: rgba(12, 12, 12, 0.45);\n44:   --accent: #B91C1C;",
          },
        ],
        isError: false,
        timestamp: t0 + 13_000,
        durationMs: 11,
      },
    },
    // Branch A: earlier serif contrast exploration
    {
      type: "message",
      id: "vg_u_br1",
      parentId: "vg_tr1",
      timestamp: iso(25_000),
      message: {
        role: "user",
        content: "Test warm grey secondary text with Bodoni Moda 13px captions.",
        timestamp: t0 + 25_000,
      },
    },
    {
      type: "message",
      id: "vg_a_br1",
      parentId: "vg_u_br1",
      timestamp: iso(40_000),
      message: {
        role: "assistant",
        provider: "anthropic",
        model: "claude-sonnet-4-20250514",
        usage: makeMockUsage(22_100, 540, 12_000),
        stopReason: "stop",
        timestamp: t0 + 40_000,
        durationMs: 1_210,
        content: [
          {
            type: "text",
            text: "Measured contrast of `rgba(12, 12, 12, 0.45)` on `#FAF8F5`: **3.6:1**, which falls short of WCAG AA (4.5:1) for small 11–13px captions. Recommend bumping `--ink-muted` to `0.60` opacity and reserving Bodoni Moda for display titles (`>= 20px`) while keeping `Inter` for micro-labels.",
          },
        ],
      },
    },
    // Branch B (HEAD): strict 3-hue palette + contrast fix
    {
      type: "message",
      id: "vg_u_main",
      parentId: "vg_tr1",
      timestamp: iso(60_000),
      message: {
        role: "user",
        content:
          "Apply strictly 3 hues (#FAF8F5, #0C0C0C, #B91C1C), zero shadows, 1px hairline rules, and bump --ink-muted to 0.60 contrast.",
        timestamp: t0 + 60_000,
      },
    },
    {
      type: "message",
      id: "vg_a_main1",
      parentId: "vg_u_main",
      timestamp: iso(80_000),
      message: {
        role: "assistant",
        provider: "anthropic",
        model: "claude-sonnet-4-20250514",
        usage: makeMockUsage(28_600, 1_180, 16_000),
        stopReason: "toolUse",
        timestamp: t0 + 80_000,
        durationMs: 2_120,
        content: [
          {
            type: "thinking",
            thinking:
              "All semantic tokens in :root / [data-theme='vogue'] must derive exclusively from Ivory #FAF8F5, Jet #0C0C0C opacities, and Crimson #B91C1C. Raising --ink-muted from 0.45 to 0.60 yields ~5.1:1 contrast against Ivory.",
          },
          {
            type: "text",
            text: "Updating `--ink-muted` to `rgba(12, 12, 12, 0.60)` and enforcing flat-surface CSS guardrails (`box-shadow: none`, `text-shadow: none`, `background-image: none`).",
          },
          {
            type: "toolCall",
            id: "call_vg_edit_2",
            name: "edit",
            arguments: {
              path: "src/styles/index.css",
              edits: [
                {
                  oldText: "--ink-muted: rgba(12, 12, 12, 0.45);",
                  newText: "--ink-muted: rgba(12, 12, 12, 0.60);",
                },
              ],
            },
          },
        ],
      },
    },
    {
      type: "message",
      id: "vg_tr2",
      parentId: "vg_a_main1",
      timestamp: iso(82_000),
      message: {
        role: "toolResult",
        toolCallId: "call_vg_edit_2",
        toolName: "edit",
        content: [{ type: "text", text: "Successfully edited src/styles/index.css" }],
        details: { diff: cssPatch, patch: cssPatch, firstChangedLine: 43 },
        isError: false,
        timestamp: t0 + 82_000,
        durationMs: 19,
      },
    },
    {
      type: "message",
      id: "vg_a_main2",
      parentId: "vg_tr2",
      timestamp: iso(95_000),
      message: {
        role: "assistant",
        provider: "anthropic",
        model: "claude-sonnet-4-20250514",
        usage: makeMockUsage(30_200, 410, 20_000),
        stopReason: "stop",
        timestamp: t0 + 95_000,
        durationMs: 980,
        content: [
          {
            type: "text",
            text: "Verified `vogue` editorial contrast (5.1:1 on muted labels) and zero shadow/glow leakage across all components.",
          },
        ],
      },
    },
  ];

  return buildRecordFromEntries({
    id,
    cwd,
    filePath,
    createdAtMs: t0,
    entries,
    labels: [
      { targetId: "vg_info", label: "INIT", timestamp: iso(0) },
      { targetId: "vg_a_br1", label: "SERIF CONTRAST", timestamp: iso(40_000) },
      { targetId: "vg_a_main2", label: "PALETTE AUDIT", timestamp: iso(95_000) },
    ],
    contextTokens: 54_200,
  });
}

function buildExplorerSessionRecord(cwd: string, now: number): MockSessionRecord {
  const id = "sess-explorer-watch-03";
  const t0 = now - 26 * 3_600_000; // Yesterday
  const iso = (offsetMs: number) => new Date(t0 + offsetMs).toISOString();
  const filePath = buildMockSessionFilePath(cwd, id, t0);

  const explorerSnippet = `pub fn is_relevant_fs_event(root: &Path, event_path: &Path) -> bool {
    let rel = event_path.strip_prefix(root).unwrap_or(event_path);
    match rel.components().next() {
        Some(Component::Normal(s)) if s == "node_modules" || s == "target" => false,
        _ => true,
    }
}`;

  const entries: SessionEntry[] = [
    {
      type: "session_info",
      id: "exp_info",
      parentId: null,
      timestamp: iso(0),
      name: "workspace-explorer-notify",
    },
    {
      type: "model_change",
      id: "exp_model",
      parentId: "exp_info",
      timestamp: iso(400),
      provider: "openai",
      modelId: "gpt-5.4",
    },
    {
      type: "message",
      id: "exp_u1",
      parentId: "exp_model",
      timestamp: iso(1_000),
      message: {
        role: "user",
        content:
          "Wire `notify-debouncer-mini` and `git status --porcelain` in `src-tauri/src/explorer.rs` with path traversal guards.",
        timestamp: t0 + 1_000,
      },
    },
    {
      type: "message",
      id: "exp_a1",
      parentId: "exp_u1",
      timestamp: iso(15_000),
      message: {
        role: "assistant",
        provider: "openai",
        model: "gpt-5.4",
        usage: makeMockUsage(24_100, 1_050, 9_500),
        stopReason: "toolUse",
        timestamp: t0 + 15_000,
        durationMs: 2_310,
        content: [
          {
            type: "text",
            text: "Implemented `is_relevant_fs_event` filtering (`node_modules`, `target`, noisy `.git/objects`), canonical path containment checks, and ran the Explorer Rust unit tests.",
          },
          {
            type: "toolCall",
            id: "call_exp_write_1",
            name: "write",
            arguments: {
              path: "src-tauri/src/explorer_filter.rs",
              content: explorerSnippet,
            },
          },
          {
            type: "toolCall",
            id: "call_exp_bash_2",
            name: "bash",
            arguments: { command: "cargo test explorer -- --nocapture" },
          },
        ],
      },
    },
    {
      type: "message",
      id: "exp_tr1",
      parentId: "exp_a1",
      timestamp: iso(16_000),
      message: {
        role: "toolResult",
        toolCallId: "call_exp_write_1",
        toolName: "write",
        content: [{ type: "text", text: "Wrote src-tauri/src/explorer_filter.rs" }],
        isError: false,
        timestamp: t0 + 16_000,
        durationMs: 12,
      },
    },
    {
      type: "message",
      id: "exp_tr2",
      parentId: "exp_tr1",
      timestamp: iso(19_000),
      message: {
        role: "toolResult",
        toolCallId: "call_exp_bash_2",
        toolName: "bash",
        content: [
          {
            type: "text",
            text: "running 3 tests\ntest explorer::tests::parses_git_porcelain_statuses ... ok\ntest explorer::tests::lists_tree_sorted_and_respects_gitignore ... ok\ntest explorer::tests::reads_text_and_detects_binary_and_blocks_traversal ... ok\n\ntest result: ok. 3 passed; 0 failed",
          },
        ],
        details: { exitCode: 0 },
        isError: false,
        timestamp: t0 + 19_000,
        durationMs: 1_440,
      },
    },
    {
      type: "message",
      id: "exp_a2",
      parentId: "exp_tr2",
      timestamp: iso(25_000),
      message: {
        role: "assistant",
        provider: "openai",
        model: "gpt-5.4",
        usage: makeMockUsage(26_000, 340, 12_000),
        stopReason: "stop",
        timestamp: t0 + 25_000,
        durationMs: 890,
        content: [
          {
            type: "text",
            text: "All 3 Rust Explorer unit tests pass and Shiki file preview tabs update on debounced workspace events.",
          },
        ],
      },
    },
  ];

  return buildRecordFromEntries({
    id,
    cwd,
    filePath,
    createdAtMs: t0,
    entries,
    labels: [
      { targetId: "exp_u1", label: "START", timestamp: iso(1_000) },
      { targetId: "exp_a2", label: "VERIFIED", timestamp: iso(25_000) },
    ],
    contextTokens: 38_400,
  });
}

function buildUnnamedFocusSessionRecord(cwd: string, now: number): MockSessionRecord {
  const id = "sess-unnamed-04";
  const t0 = now - 3 * 86_400_000; // 3 days ago
  const iso = (offsetMs: number) => new Date(t0 + offsetMs).toISOString();
  const filePath = buildMockSessionFilePath(cwd, id, t0);

  const entries: SessionEntry[] = [
    {
      type: "model_change",
      id: "unf_m1",
      parentId: null,
      timestamp: iso(200),
      provider: "google",
      modelId: "gemini-2.5-pro",
    },
    {
      type: "compaction",
      id: "unf_comp",
      parentId: "unf_m1",
      timestamp: iso(1_000),
      summary:
        "Compacted earlier WebKit focus profiling logs. Key finding: conditionally unmounting PromptInput when switching preview tabs caused textarea caret & draft loss.",
      firstKeptEntryId: "unf_u1",
      tokensBefore: 48_200,
    },
    {
      type: "message",
      id: "unf_u1",
      parentId: "unf_comp",
      timestamp: iso(2_000),
      message: {
        role: "user",
        content: "Investigate WebView focus loss after switching themes or preview tabs.",
        timestamp: t0 + 2_000,
      },
    },
    {
      type: "message",
      id: "unf_a1",
      parentId: "unf_u1",
      timestamp: iso(12_000),
      message: {
        role: "assistant",
        provider: "google",
        model: "gemini-2.5-pro",
        usage: makeMockUsage(19_800, 620, 4_000),
        stopReason: "stop",
        timestamp: t0 + 12_000,
        durationMs: 1_510,
        content: [
          {
            type: "text",
            text: "Keeping `ChatStream` and `PromptInput` mounted inside a `hidden` wrapper when previewing files or historical sessions preserves both scroll offset and unsent prompt drafts without re-focus flicker.",
          },
        ],
      },
    },
  ];

  return buildRecordFromEntries({
    id,
    cwd,
    filePath,
    createdAtMs: t0,
    entries,
    contextTokens: 24_420,
  });
}

function buildOtherRepoSessionRecord(now: number): MockSessionRecord {
  const id = "sess-other-repo-05";
  const t0 = now - 5 * 86_400_000; // 5 days ago
  const iso = (offsetMs: number) => new Date(t0 + offsetMs).toISOString();
  const filePath = buildMockSessionFilePath(OTHER_REPO_CWD, id, t0);

  const entries: SessionEntry[] = [
    {
      type: "session_info",
      id: "oth_info",
      parentId: null,
      timestamp: iso(0),
      name: "pi-mono-rpc-protocol",
    },
    {
      type: "model_change",
      id: "oth_model",
      parentId: "oth_info",
      timestamp: iso(300),
      provider: "anthropic",
      modelId: "claude-opus-4-20250514",
    },
    {
      type: "message",
      id: "oth_u1",
      parentId: "oth_model",
      timestamp: iso(1_000),
      message: {
        role: "user",
        content: "Audit `switch_session` and `get_tree` contracts in `packages/coding-agent/docs/rpc.md`.",
        timestamp: t0 + 1_000,
      },
    },
    {
      type: "message",
      id: "oth_a1",
      parentId: "oth_u1",
      timestamp: iso(14_000),
      message: {
        role: "assistant",
        provider: "anthropic",
        model: "claude-opus-4-20250514",
        usage: makeMockUsage(31_500, 880, 10_000),
        stopReason: "stop",
        timestamp: t0 + 14_000,
        durationMs: 1_960,
        content: [
          {
            type: "text",
            text: "`switch_session` accepts `{ sessionPath }` and returns `{ cancelled: boolean }`. Afterwards clients re-query `get_state`, `get_messages`, `get_tree`, and `get_session_stats` to hydrate the resumed conversation.",
          },
        ],
      },
    },
  ];

  return buildRecordFromEntries({
    id,
    cwd: OTHER_REPO_CWD,
    filePath,
    createdAtMs: t0,
    entries,
    labels: [{ targetId: "oth_a1", label: "SPEC", timestamp: iso(14_000) }],
    contextTokens: 42_380,
  });
}

export function ensureMockSessionsForCwd(cwd: string): void {
  const now = Date.now();
  if (!seededCwds.has(OTHER_REPO_CWD)) {
    seededCwds.add(OTHER_REPO_CWD);
    const otherRec = buildOtherRepoSessionRecord(now);
    registry.set(otherRec.summary.filePath, otherRec);
  }
  if (!cwd.trim() || seededCwds.has(cwd)) return;
  seededCwds.add(cwd);

  const vogue = buildVogueSessionRecord(cwd, now);
  const explorer = buildExplorerSessionRecord(cwd, now);
  const unnamed = buildUnnamedFocusSessionRecord(cwd, now);
  registry.set(vogue.summary.filePath, vogue);
  registry.set(explorer.summary.filePath, explorer);
  registry.set(unnamed.summary.filePath, unnamed);
}

function buildEntriesFromTreeAndMessages(
  tree: SessionTreeNode[],
  messages: AgentMessage[],
  sessionName: string | null,
  model: PiModel
): SessionEntry[] {
  const entries: SessionEntry[] = [];
  if (sessionName) {
    entries.push({
      type: "session_info",
      id: "live_info",
      parentId: null,
      timestamp: new Date().toISOString(),
      name: sessionName,
    });
  }

  // Prefer flattening tree nodes if available, otherwise serialize messages sequentially
  const walk = (nodes: SessionTreeNode[]) => {
    for (const node of nodes) {
      entries.push(structuredClone(node.entry));
      walk(node.children);
    }
  };
  walk(tree);

  if (entries.length === 0 && messages.length > 0) {
    let prevId: string | null = null;
    messages.forEach((msg, idx) => {
      const id = `live_msg_${idx}`;
      entries.push({
        type: "message",
        id,
        parentId: prevId,
        timestamp: new Date(msg.timestamp ?? Date.now()).toISOString(),
        message: structuredClone(msg),
      });
      prevId = id;
    });
  }

  if (entries.length > 0 && !entries.some((e) => e.type === "model_change")) {
    entries.unshift({
      type: "model_change",
      id: "live_model",
      parentId: null,
      timestamp: new Date().toISOString(),
      provider: model.provider,
      modelId: model.id,
    });
  }

  return entries;
}

export function upsertMockSessionFromTransport(params: {
  sessionId: string;
  sessionName: string | null;
  sessionFile: string;
  cwd: string;
  createdAtMs: number;
  messages: AgentMessage[];
  tree: SessionTreeNode[];
  leafId: string | null;
  model: PiModel;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  contextTokens: number;
  totalCost: number;
}): void {
  ensureMockSessionsForCwd(params.cwd);

  for (const [existingPath, rec] of registry.entries()) {
    if (
      existingPath !== params.sessionFile &&
      rec.summary.id === params.sessionId &&
      rec.summary.cwd === params.cwd
    ) {
      registry.delete(existingPath);
    }
  }

  const now = Date.now();
  const existing = registry.get(params.sessionFile);
  const firstUser = params.messages.find((m) => m.role === "user");
  const lastMsg = [...params.messages]
    .reverse()
    .find((m) => m.role === "user" || m.role === "assistant");

  const firstUserPreview = firstUser ? collapsePreview(extractEntryMessageText(firstUser)) : null;
  const lastPreview = lastMsg ? collapsePreview(extractEntryMessageText(lastMsg)) : null;
  const userCount = params.messages.filter((m) => m.role === "user").length;
  const asstCount = params.messages.filter((m) => m.role === "assistant").length;
  const toolCount = params.messages.reduce((acc, m) => {
    if (m.role !== "assistant" || !Array.isArray(m.content)) return acc;
    return acc + m.content.filter((b) => b.type === "toolCall").length;
  }, 0);

  const entries =
    existing && existing.messages.length === params.messages.length && existing.entries.length > 0
      ? existing.entries
      : buildEntriesFromTreeAndMessages(
          params.tree,
          params.messages,
          params.sessionName,
          params.model
        );

  const totalTokens = params.inputTokens + params.outputTokens + params.cacheReadTokens;
  const searchSnippets = [
    params.sessionName ?? "",
    params.sessionId,
    params.cwd,
    params.model.id,
    ...params.messages.map((m) => extractEntryMessageText(m)),
  ];

  const summary: SessionSummary = {
    id: params.sessionId,
    filePath: params.sessionFile,
    fileName: params.sessionFile.split("/").pop() || `${params.sessionId}.jsonl`,
    cwd: params.cwd,
    name: params.sessionName,
    firstUserMessage: firstUserPreview,
    lastMessagePreview: lastPreview,
    searchText: searchSnippets
      .join(" ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase()
      .slice(0, 4096),
    createdAt: new Date(params.createdAtMs).toISOString(),
    updatedAt: Math.max(now, existing?.summary.updatedAt ?? 0),
    messageCount: userCount + asstCount,
    userMessageCount: userCount,
    assistantMessageCount: asstCount,
    toolCallCount: toolCount,
    entryCount: entries.length,
    branchCount: params.tree.length === 0 ? 0 : Math.max(1, countTreeLeaves(params.tree)),
    model: params.model.id,
    provider: params.model.provider,
    totalTokens,
    totalCost: Math.round(params.totalCost * 10_000) / 10_000,
    sizeBytes: Math.max(512, params.messages.length * 640),
    version: 3,
  };

  registry.set(params.sessionFile, {
    summary,
    parentSession: existing?.parentSession ?? null,
    entries,
    tree: structuredClone(params.tree),
    leafId: params.leafId,
    messages: structuredClone(params.messages),
    modelProvider: params.model.provider,
    modelId: params.model.id,
    inputTokens: params.inputTokens,
    outputTokens: params.outputTokens,
    cacheReadTokens: params.cacheReadTokens,
    contextTokens: params.contextTokens,
    totalCost: summary.totalCost,
  });
}

export function listMockSessions(cwd: string, scope: SessionScope): SessionListPayload {
  ensureMockSessionsForCwd(cwd);
  const all = Array.from(registry.values()).map((r) => r.summary);
  const filtered =
    scope === "all"
      ? all
      : all.filter((s) => s.cwd === cwd);

  filtered.sort((a, b) => b.updatedAt - a.updatedAt);

  return {
    sessionsDir:
      scope === "cwd"
        ? `~/.pi/agent/sessions/${encodeMockSessionDir(cwd)}`
        : "~/.pi/agent/sessions",
    scope,
    sessions: filtered,
  };
}

export function readMockSession(filePath: string): SessionDetailPayload {
  const rec = registry.get(filePath);
  if (!rec) {
    throw new Error(`Mock session not found: ${filePath}`);
  }
  return {
    summary: structuredClone(rec.summary),
    parentSession: rec.parentSession,
    entries: structuredClone(rec.entries),
    tree: structuredClone(rec.tree),
    leafId: rec.leafId,
    skippedLines: 0,
  };
}

export function getMockSessionRecord(filePath: string): MockSessionRecord | null {
  const rec = registry.get(filePath);
  return rec ? structuredClone(rec) : null;
}
