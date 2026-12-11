/**
 * Exact TypeScript definitions for Pi Coding Agent RPC mode (`pi --mode rpc`).
 * Derived directly from badlogic/pi-mono:
 * - packages/coding-agent/docs/rpc.md
 * - packages/coding-agent/docs/rpc-commands.md
 * - packages/coding-agent/docs/json.md
 * - packages/coding-agent/src/modes/rpc/rpc-types.ts
 * - packages/coding-agent/src/modes/json-event.ts
 * - packages/coding-agent/src/core/session-manager.ts
 * - packages/agent/src/types.ts
 * - packages/ai/src/types.ts
 */

export type ThinkingLevel =
  | "off"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";

export type QueueMode = "all" | "one-at-a-time";

export type StopReason =
  | "pending"
  | "stop"
  | "length"
  | "toolUse"
  | "error"
  | "aborted"
  | "deferred";

export type PromptDisposition = "started" | "queued" | "handled";
export type QueuedInputDisposition = "queued" | "handled";

// ============================================================================
// Content Blocks & Usage (@earendil-works/pi-ai)
// ============================================================================

export interface TextContent {
  type: "text";
  text: string;
  textSignature?: string;
}

export interface ThinkingContent {
  type: "thinking";
  thinking: string;
  thinkingSignature?: string;
  redacted?: boolean;
}

export interface ImageContent {
  type: "image";
  data: string;
  mimeType: string;
}

export interface ToolCall {
  type: "toolCall";
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  thoughtSignature?: string;
  namespace?: string;
  argumentsError?: string;
}

export type AssistantContentBlock = TextContent | ThinkingContent | ToolCall;

export interface UsageCost {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  total: number;
  totalFromProvider?: boolean;
}

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cacheWrite1h?: number;
  reasoning?: number;
  imageOutput?: number;
  totalTokens: number;
  cost: UsageCost;
}

export interface ModelCost {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface PiModel {
  id: string;
  name: string;
  api: string;
  provider: string;
  baseUrl?: string;
  reasoning: boolean;
  input: Array<"text" | "image" | string>;
  contextWindow: number;
  maxTokens: number;
  cost?: ModelCost;
  label?: string;
}

// ============================================================================
// Messages
// ============================================================================

export interface SystemMessage {
  role: "system";
  content: string | TextContent[];
  timestamp: number;
}

export interface UserMessage {
  role: "user";
  content: string | Array<TextContent | ImageContent>;
  timestamp: number;
}

export interface AssistantMessage {
  role: "assistant";
  content: AssistantContentBlock[];
  api?: string;
  provider?: string;
  model?: string;
  usage: Usage;
  stopReason: StopReason;
  errorMessage?: string;
  timestamp: number;
  durationMs?: number;
}

export interface ToolResultMessage {
  role: "toolResult";
  toolCallId: string;
  toolName: string;
  content: Array<TextContent | ImageContent>;
  details?: Record<string, unknown>;
  isError: boolean;
  timestamp: number;
  durationMs?: number;
}

export interface BashExecutionMessage {
  role: "bashExecution";
  command: string;
  output: string;
  exitCode: number | null;
  cancelled: boolean;
  truncated: boolean;
  fullOutputPath?: string;
  timestamp: number;
  excludeFromContext?: boolean;
}

export type AgentMessage =
  | SystemMessage
  | UserMessage
  | AssistantMessage
  | ToolResultMessage
  | BashExecutionMessage
  | { role: string; content?: unknown; timestamp?: number; [key: string]: unknown };

// ============================================================================
// Session Entries, Tree & Stats
// ============================================================================

export interface SessionEntryBase {
  type: string;
  id: string;
  parentId: string | null;
  timestamp: string;
}

export interface SessionMessageEntry extends SessionEntryBase {
  type: "message";
  message: AgentMessage;
}

export interface ModelChangeEntry extends SessionEntryBase {
  type: "model_change";
  provider: string;
  modelId: string;
}

export interface ThinkingLevelChangeEntry extends SessionEntryBase {
  type: "thinking_level_change";
  thinkingLevel: string;
}

export interface CompactionEntry extends SessionEntryBase {
  type: "compaction";
  summary: string;
  firstKeptEntryId: string;
  tokensBefore: number;
}

export interface BranchSummaryEntry extends SessionEntryBase {
  type: "branch_summary";
  fromId: string;
  summary: string;
}

export interface SessionInfoEntry extends SessionEntryBase {
  type: "session_info";
  name?: string;
}

export interface GenericSessionEntry extends SessionEntryBase {
  type: "custom" | "custom_message" | "context_edit" | "label" | "usage" | string;
  [key: string]: unknown;
}

export type SessionEntry =
  | SessionMessageEntry
  | ModelChangeEntry
  | ThinkingLevelChangeEntry
  | CompactionEntry
  | BranchSummaryEntry
  | SessionInfoEntry
  | GenericSessionEntry;

export interface SessionTreeNode {
  entry: SessionEntry;
  children: SessionTreeNode[];
  label?: string;
  labelTimestamp?: string;
}

export interface ContextUsage {
  tokens: number | null;
  contextWindow: number;
  percent: number | null;
}

export interface SessionStats {
  sessionFile?: string;
  sessionId: string;
  userMessages: number;
  assistantMessages: number;
  toolCalls: number;
  toolResults: number;
  totalMessages: number;
  tokens: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
  };
  cost: number;
  contextUsage?: ContextUsage;
}

export interface CompactionResult {
  summary: string;
  firstKeptEntryId: string;
  tokensBefore: number;
  estimatedTokensAfter?: number;
  usage?: Usage;
  details?: Record<string, unknown>;
}

export interface BashResult {
  output: string;
  exitCode: number | null;
  cancelled: boolean;
  truncated: boolean;
  fullOutputPath?: string;
  fullOutputError?: string;
}

export interface RpcSlashCommand {
  name: string;
  description?: string;
  source: "extension" | "prompt" | "skill";
  sourceInfo?: Record<string, unknown>;
}

export interface RpcSessionState {
  model?: PiModel;
  thinkingLevel: ThinkingLevel;
  isStreaming: boolean;
  isCompacting: boolean;
  steeringMode: QueueMode;
  followUpMode: QueueMode;
  sessionFile?: string;
  sessionId: string;
  sessionName?: string;
  autoCompactionEnabled: boolean;
  messageCount: number;
  pendingMessageCount: number;
}

// ============================================================================
// RPC Commands (stdin) — Complete union from rpc-types.ts
// ============================================================================

export type RpcCommand =
  // Prompting
  | {
      id?: string;
      type: "prompt";
      message: string;
      images?: ImageContent[];
      streamingBehavior?: "steer" | "followUp";
    }
  | { id?: string; type: "steer"; message: string; images?: ImageContent[] }
  | { id?: string; type: "follow_up"; message: string; images?: ImageContent[] }
  | { id?: string; type: "abort" }
  | { id?: string; type: "clear_queue" }
  | { id?: string; type: "new_session"; parentSession?: string }
  // State
  | { id?: string; type: "get_state" }
  // Model
  | { id?: string; type: "set_model"; provider: string; modelId: string }
  | { id?: string; type: "cycle_model" }
  | { id?: string; type: "get_available_models" }
  // Thinking
  | { id?: string; type: "set_thinking_level"; level: ThinkingLevel }
  | { id?: string; type: "cycle_thinking_level" }
  | { id?: string; type: "get_available_thinking_levels" }
  // Queue modes
  | { id?: string; type: "set_steering_mode"; mode: QueueMode }
  | { id?: string; type: "set_follow_up_mode"; mode: QueueMode }
  // Compaction
  | { id?: string; type: "compact"; customInstructions?: string }
  | { id?: string; type: "set_auto_compaction"; enabled: boolean }
  // Retry
  | { id?: string; type: "set_auto_retry"; enabled: boolean }
  | { id?: string; type: "abort_retry" }
  // Bash
  | { id?: string; type: "bash"; command: string; excludeFromContext?: boolean }
  | { id?: string; type: "abort_bash" }
  // Session
  | { id?: string; type: "get_session_stats" }
  | { id?: string; type: "export_html"; outputPath?: string }
  | { id?: string; type: "switch_session"; sessionPath: string }
  | { id?: string; type: "fork"; entryId: string }
  | { id?: string; type: "clone" }
  | { id?: string; type: "get_fork_messages" }
  | { id?: string; type: "get_entries"; since?: string }
  | { id?: string; type: "get_tree" }
  | { id?: string; type: "get_last_assistant_text" }
  | { id?: string; type: "set_session_name"; name: string }
  // Messages & Commands
  | { id?: string; type: "get_messages" }
  | { id?: string; type: "get_commands" };

export type RpcCommandType = RpcCommand["type"];

// ============================================================================
// RPC Responses (stdout)
// ============================================================================

export type RpcResponse =
  | { id?: string; type: "response"; command: "prompt"; success: true; data: { disposition: PromptDisposition } }
  | { id?: string; type: "response"; command: "steer"; success: true; data: { disposition: QueuedInputDisposition } }
  | { id?: string; type: "response"; command: "follow_up"; success: true; data: { disposition: QueuedInputDisposition } }
  | { id?: string; type: "response"; command: "abort"; success: true }
  | { id?: string; type: "response"; command: "clear_queue"; success: true; data: { steering: string[]; followUp: string[] } }
  | { id?: string; type: "response"; command: "new_session"; success: true; data: { cancelled: boolean } }
  | { id?: string; type: "response"; command: "get_state"; success: true; data: RpcSessionState }
  | { id?: string; type: "response"; command: "set_model"; success: true; data: PiModel }
  | {
      id?: string;
      type: "response";
      command: "cycle_model";
      success: true;
      data: { model: PiModel; thinkingLevel: ThinkingLevel; isScoped: boolean } | null;
    }
  | { id?: string; type: "response"; command: "get_available_models"; success: true; data: { models: PiModel[] } }
  | { id?: string; type: "response"; command: "set_thinking_level"; success: true }
  | { id?: string; type: "response"; command: "cycle_thinking_level"; success: true; data: { level: ThinkingLevel } | null }
  | { id?: string; type: "response"; command: "get_available_thinking_levels"; success: true; data: { levels: ThinkingLevel[] } }
  | { id?: string; type: "response"; command: "set_steering_mode"; success: true }
  | { id?: string; type: "response"; command: "set_follow_up_mode"; success: true }
  | { id?: string; type: "response"; command: "compact"; success: true; data: CompactionResult }
  | { id?: string; type: "response"; command: "set_auto_compaction"; success: true }
  | { id?: string; type: "response"; command: "set_auto_retry"; success: true }
  | { id?: string; type: "response"; command: "abort_retry"; success: true }
  | { id?: string; type: "response"; command: "bash"; success: true; data: BashResult }
  | { id?: string; type: "response"; command: "abort_bash"; success: true }
  | { id?: string; type: "response"; command: "get_session_stats"; success: true; data: SessionStats }
  | { id?: string; type: "response"; command: "export_html"; success: true; data: { path: string } }
  | { id?: string; type: "response"; command: "switch_session"; success: true; data: { cancelled: boolean } }
  | { id?: string; type: "response"; command: "fork"; success: true; data: { text: string; cancelled: boolean } }
  | { id?: string; type: "response"; command: "clone"; success: true; data: { cancelled: boolean } }
  | {
      id?: string;
      type: "response";
      command: "get_fork_messages";
      success: true;
      data: { messages: Array<{ entryId: string; text: string }> };
    }
  | {
      id?: string;
      type: "response";
      command: "get_entries";
      success: true;
      data: { entries: SessionEntry[]; leafId: string | null };
    }
  | {
      id?: string;
      type: "response";
      command: "get_tree";
      success: true;
      data: { tree: SessionTreeNode[]; leafId: string | null };
    }
  | { id?: string; type: "response"; command: "get_last_assistant_text"; success: true; data: { text: string | null } }
  | { id?: string; type: "response"; command: "set_session_name"; success: true }
  | { id?: string; type: "response"; command: "get_messages"; success: true; data: { messages: AgentMessage[] } }
  | { id?: string; type: "response"; command: "get_commands"; success: true; data: { commands: RpcSlashCommand[] } }
  | { id?: string; type: "response"; command: string; success: false; error: string };

// ============================================================================
// Streaming & Session Events (stdout) — json.md & json-event.ts
// ============================================================================

export type JsonAssistantMessageEvent =
  | { type: "start" }
  | { type: "text_start"; contentIndex: number }
  | { type: "text_delta"; contentIndex: number; delta: string }
  | { type: "text_end"; contentIndex: number; content: string }
  | { type: "thinking_start"; contentIndex: number }
  | { type: "thinking_delta"; contentIndex: number; delta: string }
  | { type: "thinking_end"; contentIndex: number; content: string }
  | { type: "toolcall_start"; contentIndex: number; id?: string; toolName?: string }
  | { type: "toolcall_delta"; contentIndex: number; delta: string }
  | { type: "toolcall_end"; contentIndex: number; toolCall: ToolCall }
  | { type: "done"; reason: Extract<StopReason, "stop" | "length" | "toolUse" | "deferred">; message: AssistantMessage }
  | { type: "error"; reason: Extract<StopReason, "aborted" | "error">; error: AssistantMessage };

export interface ToolExecutionResult {
  content?: Array<TextContent | ImageContent>;
  details?: Record<string, unknown>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export type JsonAgentSessionEvent =
  // Agent & Turn lifecycle
  | { type: "agent_start" }
  | { type: "agent_end"; messages: AgentMessage[]; willRetry?: boolean }
  | { type: "agent_settled"; aborted: boolean }
  | { type: "turn_start" }
  | { type: "turn_end"; message: AgentMessage; toolResults: ToolResultMessage[] }
  // Message lifecycle
  | { type: "message_start"; message: AgentMessage }
  | {
      type: "message_update";
      usage?: Usage;
      message?: AgentMessage;
      assistantMessageEvent: JsonAssistantMessageEvent;
    }
  | { type: "message_end"; message: AgentMessage }
  // Tool execution lifecycle
  | {
      type: "tool_execution_start";
      toolCallId: string;
      toolName: string;
      args: Record<string, unknown>;
    }
  | {
      type: "tool_execution_update";
      toolCallId: string;
      toolName: string;
      args: Record<string, unknown>;
      partialResult: ToolExecutionResult;
    }
  | {
      type: "tool_execution_end";
      toolCallId: string;
      toolName: string;
      result: ToolExecutionResult;
      isError: boolean;
      durationMs?: number;
    }
  // Queue & state events
  | { type: "queue_update"; steering: string[]; followUp: string[] }
  | { type: "entry_appended"; entry: SessionEntry }
  | { type: "session_info_changed"; name?: string }
  | { type: "thinking_level_changed"; level: ThinkingLevel }
  // Compaction events
  | { type: "compaction_start"; reason: "manual" | "threshold" | "overflow" }
  | {
      type: "compaction_end";
      reason: "manual" | "threshold" | "overflow";
      result?: CompactionResult;
      aborted: boolean;
      willRetry: boolean;
      errorMessage?: string;
    }
  // Retry events
  | {
      type: "auto_retry_start";
      attempt: number;
      maxAttempts: number;
      delayMs: number;
      errorMessage: string;
    }
  | { type: "auto_retry_end"; success: boolean; attempt: number; finalError?: string }
  | {
      type: "summarization_retry_scheduled";
      attempt: number;
      maxAttempts: number;
      delayMs: number;
      errorMessage: string;
    }
  | {
      type: "summarization_retry_attempt_start";
      source: "compaction" | "branchSummary";
      reason?: "manual" | "threshold" | "overflow";
    }
  | { type: "summarization_retry_finished" }
  // RPC-only events
  | { type: "bash_execution_update"; id?: string; delta: string }
  | { type: "extension_error"; extensionPath: string; event: string; error: string };

// ============================================================================
// Extension UI Subprotocol
// ============================================================================

export type RpcExtensionUIRequest =
  | { type: "extension_ui_request"; id: string; method: "select"; title: string; options: string[]; timeout?: number }
  | { type: "extension_ui_request"; id: string; method: "confirm"; title: string; message: string; timeout?: number }
  | { type: "extension_ui_request"; id: string; method: "input"; title: string; placeholder?: string; timeout?: number }
  | { type: "extension_ui_request"; id: string; method: "editor"; title: string; prefill?: string }
  | { type: "extension_ui_request"; id: string; method: "notify"; message: string; notifyType?: "info" | "warning" | "error" }
  | { type: "extension_ui_request"; id: string; method: "setStatus"; statusKey: string; statusText: string | undefined }
  | {
      type: "extension_ui_request";
      id: string;
      method: "setWidget";
      widgetKey: string;
      widgetLines: string[] | undefined;
      widgetPlacement?: "aboveEditor" | "belowEditor";
    }
  | { type: "extension_ui_request"; id: string; method: "setTitle"; title: string }
  | { type: "extension_ui_request"; id: string; method: "set_editor_text"; text: string };

export type RpcExtensionUIResponse =
  | { type: "extension_ui_response"; id: string; value: string }
  | { type: "extension_ui_response"; id: string; confirmed: boolean }
  | { type: "extension_ui_response"; id: string; cancelled: true };

export type PiRpcWireRecord = RpcResponse | JsonAgentSessionEvent | RpcExtensionUIRequest;

// ============================================================================
// Tauri Host Bridge Payloads
// ============================================================================

export interface PiStatusPayload {
  status: "running" | "stopped" | "not_found";
  pid: number | null;
  cwd: string | null;
  piPath: string | null;
}

export interface PiPathInfo {
  path: string | null;
  customPath: string | null;
  mergedPath: string;
}

export interface PiExitPayload {
  code: number | null;
  signal: number | null;
  unexpected: boolean;
}

export interface PiParseErrorPayload {
  raw: string;
  error: string;
}

export interface SkillInfo {
  id: string;
  name: string;
  description: string;
  path: string;
}

export interface SkillsListPayload {
  skillsDir: string;
  resolvedDir: string;
  skills: SkillInfo[];
}

// ============================================================================
// Historical Session Discovery & Inspection Payloads (Tauri Host Bridge)
// ============================================================================

export type SessionScope = "cwd" | "all";

export interface SessionSummary {
  id: string;
  filePath: string;
  fileName: string;
  cwd: string;
  name: string | null;
  firstUserMessage: string | null;
  lastMessagePreview: string | null;
  searchText: string;
  createdAt: string;
  updatedAt: number;
  messageCount: number;
  userMessageCount: number;
  assistantMessageCount: number;
  toolCallCount: number;
  entryCount: number;
  branchCount: number;
  model: string | null;
  provider: string | null;
  totalTokens: number;
  totalCost: number;
  sizeBytes: number;
  version: number;
}

export interface SessionListPayload {
  sessionsDir: string;
  scope: SessionScope;
  sessions: SessionSummary[];
}

export interface SessionDetailPayload {
  summary: SessionSummary;
  parentSession: string | null;
  entries: SessionEntry[];
  tree: SessionTreeNode[];
  leafId: string | null;
  skippedLines: number;
}
