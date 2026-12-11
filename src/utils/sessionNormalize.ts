import type {
  AgentMessage,
  AssistantContentBlock,
  AssistantMessage,
  BashExecutionMessage,
  BranchSummaryEntry,
  CompactionEntry,
  ImageContent,
  SessionEntry,
  ToolResultMessage,
  Usage,
} from "../pi/protocol";
import { extractTextFromToolContent } from "./pathFormat";

export interface UiContentBlock {
  type: "text" | "thinking" | "toolCall";
  text?: string;
  thinking?: string;
  toolCallId?: string;
  toolName?: string;
  toolArgs?: Record<string, unknown>;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  blocks: UiContentBlock[];
  images?: ImageContent[];
  timestamp: number;
  isStreaming?: boolean;
  stopReason?: string;
  errorMessage?: string;
  model?: string;
  usage?: Usage;
}

export interface ToolCallRecord {
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  status: "running" | "success" | "error";
  outputText: string;
  diffText?: string;
  exitCode?: number | null;
  durationMs?: number;
  isError: boolean;
}

export function extractExitCode(
  result: { details?: Record<string, unknown>; structuredContent?: Record<string, unknown> } | undefined,
  outputText: string,
  isError: boolean
): number | null {
  const sc = result?.structuredContent;
  if (sc && typeof sc.exit_code === "number") return sc.exit_code;
  const det = result?.details;
  if (det && typeof det.exitCode === "number") return det.exitCode;
  const match = outputText.match(/Command exited with code (\d+)/i);
  if (match) return Number(match[1]);
  return isError ? 1 : 0;
}

export function extractDiffText(
  toolName: string,
  args: Record<string, unknown>,
  details?: Record<string, unknown>
): string | undefined {
  if (details) {
    if (typeof details.patch === "string" && details.patch.trim()) return details.patch;
    if (typeof details.diff === "string" && details.diff.trim()) return details.diff;
  }
  if (toolName === "write" && typeof args.content === "string") {
    const filePath = typeof args.path === "string" ? args.path : "new-file";
    const lines = args.content.split("\n").map((l) => `+${l}`);
    return `--- /dev/null\n+++ b/${filePath}\n@@ -0,0 +1,${lines.length} @@\n${lines.join("\n")}`;
  }
  if (toolName === "edit") {
    const filePath = typeof args.path === "string" ? args.path : "file";
    const edits = Array.isArray(args.edits) ? args.edits : [];
    const hunks: string[] = [];
    for (const e of edits) {
      if (e && typeof e === "object") {
        const rec = e as Record<string, unknown>;
        const oldText = typeof rec.oldText === "string" ? rec.oldText : "";
        const newText = typeof rec.newText === "string" ? rec.newText : "";
        if (oldText || newText) {
          hunks.push(
            [
              ...oldText.split("\n").map((l) => `-${l}`),
              ...newText.split("\n").map((l) => `+${l}`),
            ].join("\n")
          );
        }
      }
    }
    if (hunks.length > 0) {
      return `--- a/${filePath}\n+++ b/${filePath}\n@@ -1 +1 @@\n${hunks.join("\n")}`;
    }
  }
  return undefined;
}

export function normalizeHistoryMessages(
  rawMessages: AgentMessage[],
  sharedToolCalls?: Record<string, ToolCallRecord>,
  idPrefix = "hist"
): {
  messages: ChatMessage[];
  toolCalls: Record<string, ToolCallRecord>;
} {
  const messages: ChatMessage[] = [];
  const toolCalls: Record<string, ToolCallRecord> = sharedToolCalls
    ? { ...sharedToolCalls }
    : {};

  rawMessages.forEach((msg, index) => {
    const ts = typeof msg.timestamp === "number" ? msg.timestamp : Date.now();
    if (msg.role === "user") {
      const blocks: UiContentBlock[] = [];
      const images: ImageContent[] = [];
      if (typeof msg.content === "string") {
        blocks.push({ type: "text", text: msg.content });
      } else if (Array.isArray(msg.content)) {
        for (const item of msg.content) {
          if (item.type === "text") {
            blocks.push({ type: "text", text: item.text });
          } else if (item.type === "image") {
            images.push(item);
          }
        }
      }
      messages.push({
        id: `${idPrefix}-user-${index}-${ts}`,
        role: "user",
        blocks,
        images: images.length > 0 ? images : undefined,
        timestamp: ts,
      });
    } else if (msg.role === "assistant") {
      const aMsg = msg as AssistantMessage;
      const blocks: UiContentBlock[] = [];
      const contentArr = Array.isArray(aMsg.content) ? aMsg.content : [];
      for (const part of contentArr as AssistantContentBlock[]) {
        if (part.type === "thinking") {
          blocks.push({ type: "thinking", thinking: part.thinking });
        } else if (part.type === "text") {
          blocks.push({ type: "text", text: part.text });
        } else if (part.type === "toolCall") {
          blocks.push({
            type: "toolCall",
            toolCallId: part.id,
            toolName: part.name,
            toolArgs: part.arguments ?? {},
          });
          if (!toolCalls[part.id]) {
            toolCalls[part.id] = {
              toolCallId: part.id,
              toolName: part.name,
              args: part.arguments ?? {},
              status: "running",
              outputText: "",
              diffText: extractDiffText(part.name, part.arguments ?? {}),
              isError: false,
            };
          }
        }
      }
      messages.push({
        id: `${idPrefix}-asst-${index}-${ts}`,
        role: "assistant",
        blocks,
        timestamp: ts,
        isStreaming: false,
        stopReason: aMsg.stopReason,
        errorMessage: aMsg.errorMessage,
        model: aMsg.model,
        usage: aMsg.usage,
      });
    } else if (msg.role === "toolResult") {
      const tr = msg as ToolResultMessage;
      const outputText = extractTextFromToolContent(tr.content);
      const existing = toolCalls[tr.toolCallId];
      const args = existing?.args ?? {};
      toolCalls[tr.toolCallId] = {
        toolCallId: tr.toolCallId,
        toolName: tr.toolName,
        args,
        status: tr.isError ? "error" : "success",
        outputText,
        diffText: extractDiffText(tr.toolName, args, tr.details) ?? existing?.diffText,
        exitCode:
          tr.toolName === "bash" ? extractExitCode(tr, outputText, tr.isError) : undefined,
        durationMs: tr.durationMs,
        isError: tr.isError,
      };
    } else if (msg.role === "bashExecution") {
      const bMsg = msg as BashExecutionMessage;
      const toolCallId = `${idPrefix}-bash-exec-${index}-${ts}`;
      const isErr =
        Boolean(bMsg.cancelled) ||
        (typeof bMsg.exitCode === "number" && bMsg.exitCode !== 0);
      const command = typeof bMsg.command === "string" ? bMsg.command : "";
      toolCalls[toolCallId] = {
        toolCallId,
        toolName: "bash",
        args: { command },
        status: isErr ? "error" : "success",
        outputText: typeof bMsg.output === "string" ? bMsg.output : "",
        exitCode: bMsg.exitCode ?? null,
        isError: isErr,
      };
      messages.push({
        id: `${idPrefix}-bash-${index}-${ts}`,
        role: "assistant",
        blocks: [
          {
            type: "toolCall",
            toolCallId,
            toolName: "bash",
            toolArgs: { command },
          },
        ],
        timestamp: ts,
        isStreaming: false,
        stopReason: bMsg.cancelled ? "aborted" : "stop",
      });
    }
  });

  return { messages, toolCalls };
}

function parseEntryTimestampMs(entry: SessionEntry): number {
  if ("message" in entry && entry.message && typeof entry.message === "object") {
    const msgTs = (entry.message as { timestamp?: unknown }).timestamp;
    if (typeof msgTs === "number" && Number.isFinite(msgTs)) {
      return msgTs;
    }
  }
  if (typeof entry.timestamp === "string") {
    const parsed = Date.parse(entry.timestamp);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

export interface BranchViewResult {
  messages: ChatMessage[];
  toolCalls: Record<string, ToolCallRecord>;
  pathEntryIds: string[];
  branchModel: string | null;
}

export function buildBranchView(
  entries: SessionEntry[],
  targetLeafId: string | null
): BranchViewResult {
  if (!Array.isArray(entries) || entries.length === 0) {
    return {
      messages: [],
      toolCalls: {},
      pathEntryIds: [],
      branchModel: null,
    };
  }

  const byId = new Map<string, SessionEntry>();
  for (const entry of entries) {
    if (entry && typeof entry.id === "string" && entry.id) {
      if (!byId.has(entry.id)) {
        byId.set(entry.id, entry);
      }
    }
  }

  const startId =
    targetLeafId && byId.has(targetLeafId)
      ? targetLeafId
      : (entries[entries.length - 1]?.id ?? null);

  const reversedPath: SessionEntry[] = [];
  const visited = new Set<string>();
  let cursorId: string | null = startId;

  while (cursorId && !visited.has(cursorId)) {
    const node = byId.get(cursorId);
    if (!node) break;
    visited.add(cursorId);
    reversedPath.push(node);
    cursorId = node.parentId ?? null;
  }

  const path = reversedPath.reverse();
  const pathEntryIds = path.map((e) => e.id);

  let branchModel: string | null = null;
  const messages: ChatMessage[] = [];
  let toolCalls: Record<string, ToolCallRecord> = {};

  path.forEach((entry, idx) => {
    if (entry.type === "model_change" && "modelId" in entry && typeof entry.modelId === "string") {
      branchModel = entry.modelId;
      return;
    }

    if (entry.type === "compaction") {
      const comp = entry as CompactionEntry;
      const summary = typeof comp.summary === "string" ? comp.summary.trim() : "";
      const tokensLabel =
        typeof comp.tokensBefore === "number"
          ? ` (${comp.tokensBefore.toLocaleString()} tokens compacted)`
          : "";
      messages.push({
        id: `branch-compaction-${entry.id}-${idx}`,
        role: "system",
        blocks: [
          {
            type: "text",
            text: `[COMPACTION SUMMARY]${tokensLabel}\n\n${summary || "(no summary)"}`,
          },
        ],
        timestamp: parseEntryTimestampMs(entry),
      });
      return;
    }

    if (entry.type === "branch_summary") {
      const br = entry as BranchSummaryEntry;
      const summary = typeof br.summary === "string" ? br.summary.trim() : "";
      messages.push({
        id: `branch-summary-${entry.id}-${idx}`,
        role: "system",
        blocks: [
          {
            type: "text",
            text: `[BRANCH SUMMARY]\n\n${summary || "(no summary)"}`,
          },
        ],
        timestamp: parseEntryTimestampMs(entry),
      });
      return;
    }

    if (entry.type === "message" && "message" in entry && entry.message) {
      const msg = entry.message as AgentMessage;
      if (msg.role === "assistant" && "model" in msg && typeof msg.model === "string" && msg.model) {
        branchModel = msg.model;
      }
      const norm = normalizeHistoryMessages([msg], toolCalls, `br-${entry.id}-${idx}`);
      toolCalls = norm.toolCalls;
      messages.push(...norm.messages);
    }
  });

  return {
    messages,
    toolCalls,
    pathEntryIds,
    branchModel,
  };
}
