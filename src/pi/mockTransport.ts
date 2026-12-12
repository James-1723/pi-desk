import {
  buildMockSessionFilePath,
  getMockSessionRecord,
  upsertMockSessionFromTransport,
} from "../sessions/mockSessions";
import type {
  AgentMessage,
  AssistantMessage,
  PiModel,
  PiRpcWireRecord,
  RpcCommand,
  RpcExtensionUIResponse,
  SessionStats,
  SessionTreeNode,
  ThinkingLevel,
  ToolResultMessage,
  Usage,
} from "./protocol";
import type { PiTransport, TransportConnectOptions } from "./transport";

const MOCK_MODELS: PiModel[] = [
  {
    id: "claude-sonnet-4-20250514",
    name: "Claude Sonnet 4",
    api: "anthropic-messages",
    provider: "anthropic",
    reasoning: true,
    input: ["text", "image"],
    contextWindow: 200_000,
    maxTokens: 16_384,
    cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  },
  {
    id: "claude-opus-4-20250514",
    name: "Claude Opus 4",
    api: "anthropic-messages",
    provider: "anthropic",
    reasoning: true,
    input: ["text", "image"],
    contextWindow: 200_000,
    maxTokens: 16_384,
    cost: { input: 15, output: 75, cacheRead: 1.5, cacheWrite: 18.75 },
  },
  {
    id: "gpt-5.4",
    name: "GPT-5.4",
    api: "openai-responses",
    provider: "openai",
    reasoning: true,
    input: ["text", "image"],
    contextWindow: 128_000,
    maxTokens: 16_384,
    cost: { input: 2.5, output: 10, cacheRead: 0.625, cacheWrite: 0 },
  },
  {
    id: "gemini-2.5-pro",
    name: "Gemini 2.5 Pro",
    api: "google-generative-ai",
    provider: "google",
    reasoning: true,
    input: ["text", "image"],
    contextWindow: 1_000_000,
    maxTokens: 65_536,
    cost: { input: 1.25, output: 10, cacheRead: 0.31, cacheWrite: 0 },
  },
  {
    id: "google/gemma-4-12b-qat",
    name: "Gemma 4 12B (LM Studio)",
    api: "openai-completions",
    provider: "lmstudio",
    baseUrl: "http://localhost:1234/v1",
    reasoning: false,
    input: ["text"],
    contextWindow: 32_768,
    maxTokens: 8_192,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  },
];

const INITIAL_EDIT_PATCH = `--- a/src-tauri/src/pi/io.rs
+++ b/src-tauri/src/pi/io.rs
@@ -14,11 +14,15 @@
 pub fn spawn_stdout_reader(stdout: ChildStdout, app: AppHandle) -> JoinHandle<()> {
     tokio::spawn(async move {
         let mut reader = BufReader::new(stdout);
-        let mut line = String::new();
+        let mut buf = Vec::<u8>::with_capacity(8192);
         loop {
-            line.clear();
-            match reader.read_line(&mut line).await {
+            buf.clear();
+            // Strictly split on LF (0x0A) so U+2028/U+2029 inside JSON strings stay intact
+            match reader.read_until(b'\\n', &mut buf).await {
                 Ok(0) => break,
                 Ok(_) => {
+                    if buf.last() == Some(&b'\\n') { buf.pop(); }
+                    if buf.last() == Some(&b'\\r') { buf.pop(); }
                     let parsed = serde_json::from_str::<serde_json::Value>(&line);`;

const INITIAL_WRITE_CONTENT = `#[test]
fn preserves_unicode_line_separators_inside_json_record() {
    let payload = "{\\"type\\":\\"message_update\\",\\"delta\\":\\"line1\\u2028line2\\u2029line3\\"}\\n";
    let mut cursor = std::io::Cursor::new(payload.as_bytes());
    let mut buf = Vec::new();
    let n = std::io::BufRead::read_until(&mut cursor, b'\\n', &mut buf).unwrap();
    assert_eq!(n, payload.len());
    let value: serde_json::Value = serde_json::from_slice(&buf).unwrap();
    assert_eq!(value["type"], "message_update");
}`;

function makeUsage(input: number, output: number, cacheRead = 0): Usage {
  return {
    input,
    output,
    cacheRead,
    cacheWrite: 0,
    totalTokens: input + output + cacheRead,
    cost: {
      input: (input / 1_000_000) * 3,
      output: (output / 1_000_000) * 15,
      cacheRead: (cacheRead / 1_000_000) * 0.3,
      cacheWrite: 0,
      total: (input / 1_000_000) * 3 + (output / 1_000_000) * 15 + (cacheRead / 1_000_000) * 0.3,
    },
  };
}

function buildInitialMessages(now: number): AgentMessage[] {
  const user1: AgentMessage = {
    role: "user",
    content:
      "Audit `src-tauri/src/pi/io.rs` for strict LF-only JSONL framing, add a regression test for U+2028 / U+2029, and run `cargo test`.",
    timestamp: now - 120_000,
  };

  const assistant1: AssistantMessage = {
    role: "assistant",
    content: [
      {
        type: "thinking",
        thinking:
          "Pi RPC mode specifies strict LF-only framing on stdout because JSON strings may contain unescaped U+2028 or U+2029 characters. I should inspect `src-tauri/src/pi/io.rs`, switch the reader to `BufReader::read_until(b'\\n', &mut buf)` with `String::from_utf8_lossy`, write a focused unit test, and execute `cargo test` to verify.",
      },
      {
        type: "text",
        text: "I will inspect the stdout reader, tighten JSONL framing to split **strictly on LF (`0x0A`)**, add a Unicode separator regression test, and verify with `cargo test`.\n\n```rust\n// Required invariant from packages/coding-agent/docs/rpc.md\nwhile reader.read_until(b'\\n', &mut buf).await? > 0 {\n    // Strip trailing \\r\\n or \\n without splitting on U+2028 / U+2029\n}\n```",
      },
      {
        type: "toolCall",
        id: "call_mock_read_1",
        name: "read",
        arguments: { path: "src-tauri/src/pi/io.rs", offset: 1, limit: 48 },
      },
      {
        type: "toolCall",
        id: "call_mock_edit_2",
        name: "edit",
        arguments: {
          path: "src-tauri/src/pi/io.rs",
          edits: [
            {
              oldText: "let mut line = String::new();\nmatch reader.read_line(&mut line).await {",
              newText:
                "let mut buf = Vec::<u8>::with_capacity(8192);\nmatch reader.read_until(b'\\n', &mut buf).await {",
            },
          ],
        },
      },
      {
        type: "toolCall",
        id: "call_mock_write_3",
        name: "write",
        arguments: {
          path: "src-tauri/tests/jsonl_framing.rs",
          content: INITIAL_WRITE_CONTENT,
        },
      },
      {
        type: "toolCall",
        id: "call_mock_bash_4",
        name: "bash",
        arguments: { command: "cargo test --test jsonl_framing" },
      },
    ],
    provider: "anthropic",
    model: "claude-sonnet-4-20250514",
    usage: makeUsage(42_800, 1_940, 18_200),
    stopReason: "toolUse",
    timestamp: now - 110_000,
    durationMs: 3_420,
  };

  const resRead: ToolResultMessage = {
    role: "toolResult",
    toolCallId: "call_mock_read_1",
    toolName: "read",
    content: [
      {
        type: "text",
        text: `1: use tokio::io::{AsyncBufReadExt, BufReader};\n2: use tokio::process::ChildStdout;\n3: \n4: pub fn spawn_stdout_reader(stdout: ChildStdout, app: AppHandle) -> JoinHandle<()> {\n5:     tokio::spawn(async move {\n6:         let mut reader = BufReader::new(stdout);\n7:         let mut line = String::new();\n8:         loop {\n9:             line.clear();\n10:             match reader.read_line(&mut line).await {\n11:                 Ok(0) => break,\n12:                 Ok(_) => { /* parse json */ }\n13:             }\n14:         }\n15:     })\n16: }`,
      },
    ],
    isError: false,
    timestamp: now - 105_000,
    durationMs: 14,
  };

  const resEdit: ToolResultMessage = {
    role: "toolResult",
    toolCallId: "call_mock_edit_2",
    toolName: "edit",
    content: [{ type: "text", text: "Successfully edited src-tauri/src/pi/io.rs" }],
    details: {
      diff: INITIAL_EDIT_PATCH,
      patch: INITIAL_EDIT_PATCH,
      firstChangedLine: 17,
    },
    isError: false,
    timestamp: now - 98_000,
    durationMs: 28,
  };

  const resWrite: ToolResultMessage = {
    role: "toolResult",
    toolCallId: "call_mock_write_3",
    toolName: "write",
    content: [{ type: "text", text: "Successfully wrote to src-tauri/tests/jsonl_framing.rs" }],
    isError: false,
    timestamp: now - 92_000,
    durationMs: 19,
  };

  const resBashError: ToolResultMessage = {
    role: "toolResult",
    toolCallId: "call_mock_bash_4",
    toolName: "bash",
    content: [
      {
        type: "text",
        text: `   Compiling luther v0.1.0 (/Users/bauhaus/workspace/pi-desk/src-tauri)\nerror[E0425]: cannot find value \`line\` in this scope\n  --> src-tauri/src/pi/io.rs:27:76\n   |\n27 |                     let parsed = serde_json::from_str::<serde_json::Value>(&line);\n   |                                                                            ^^^^ not found in this scope\n\nerror: could not compile \`luther\` (lib) due to 1 previous error\n\nCommand exited with code 101`,
      },
    ],
    details: { exitCode: 101 },
    isError: true,
    timestamp: now - 85_000,
    durationMs: 1_820,
  };

  return [user1, assistant1, resRead, resEdit, resWrite, resBashError];
}

function buildInitialTree(now: number): { tree: SessionTreeNode[]; leafId: string } {
  const iso = (offsetMs: number) => new Date(now - offsetMs).toISOString();
  const root: SessionTreeNode = {
    entry: {
      type: "message",
      id: "entry_root_01",
      parentId: null,
      timestamp: iso(240_000),
      message: {
        role: "user",
        content: "Bootstrap Luther macOS RPC client architecture",
        timestamp: now - 240_000,
      },
    },
    label: "INIT",
    children: [
      {
        entry: {
          type: "message",
          id: "entry_branch_a1",
          parentId: "entry_root_01",
          timestamp: iso(190_000),
          message: {
            role: "assistant",
            content: [{ type: "text", text: "Drafted readline-based stdout parser." }],
            usage: makeUsage(8_200, 620),
            stopReason: "stop",
            timestamp: now - 190_000,
          },
        },
        label: "ALT / READLINE",
        children: [
          {
            entry: {
              type: "message",
              id: "entry_branch_a2",
              parentId: "entry_branch_a1",
              timestamp: iso(170_000),
              message: {
                role: "user",
                content: "Wait — readline splits U+2028; abandon this branch.",
                timestamp: now - 170_000,
              },
            },
            children: [],
          },
        ],
      },
      {
        entry: {
          type: "message",
          id: "entry_branch_b1",
          parentId: "entry_root_01",
          timestamp: iso(120_000),
          message: {
            role: "user",
            content: "Audit io.rs for LF-only JSONL framing + cargo test",
            timestamp: now - 120_000,
          },
        },
        label: "LF FRAMING",
        children: [
          {
            entry: {
              type: "message",
              id: "entry_branch_b2",
              parentId: "entry_branch_b1",
              timestamp: iso(85_000),
              message: {
                role: "assistant",
                content: [{ type: "text", text: "Updated io.rs and ran jsonl_framing test." }],
                usage: makeUsage(42_800, 1_940, 18_200),
                stopReason: "toolUse",
                timestamp: now - 85_000,
              },
            },
            children: [
              {
                entry: {
                  type: "message",
                  id: "entry_branch_b3",
                  parentId: "entry_branch_b2",
                  timestamp: iso(15_000),
                  message: {
                    role: "assistant",
                    content: [{ type: "text", text: "Patched `line` binding and verified green tests." }],
                    usage: makeUsage(64_200, 1_120, 40_000),
                    stopReason: "stop",
                    timestamp: now - 15_000,
                  },
                },
                label: "HEAD",
                children: [],
              },
            ],
          },
        ],
      },
    ],
  };

  return { tree: [root], leafId: "entry_branch_b3" };
}

const INITIAL_MOCK_CREATED_AT = Date.now() - 240_000;

export class MockTransport implements PiTransport {
  readonly kind = "mock" as const;

  private eventListeners = new Set<(event: PiRpcWireRecord) => void>();
  private stderrListeners = new Set<(line: string) => void>();
  private timers = new Set<ReturnType<typeof setTimeout>>();

  private cwd = "/Users/bauhaus/workspace/pi-desk";
  private createdAtMs = INITIAL_MOCK_CREATED_AT;
  private sessionId = "sess-bauhaus-1923";
  private sessionName: string | null = "luther-rpc-audit";
  private sessionFile = buildMockSessionFilePath(
    "/Users/bauhaus/workspace/pi-desk",
    "sess-bauhaus-1923",
    INITIAL_MOCK_CREATED_AT
  );
  private currentModel: PiModel = MOCK_MODELS[0];
  private thinkingLevel: ThinkingLevel = "medium";
  private isStreaming = false;
  private messages: AgentMessage[] = [];
  private tree: SessionTreeNode[] = [];
  private leafId: string | null = null;
  private totalInputTokens = 115_200;
  private totalOutputTokens = 3_680;
  private totalCacheRead = 58_200;
  private contextTokens = 128_400;
  private totalCost = 0.42;
  private turnSeq = 1;
  private hasPlayedIntroStream = false;

  constructor() {
    const now = Date.now();
    this.createdAtMs = INITIAL_MOCK_CREATED_AT;
    this.messages = buildInitialMessages(now);
    const initialTree = buildInitialTree(now);
    this.tree = initialTree.tree;
    this.leafId = initialTree.leafId;
    this.sessionFile = buildMockSessionFilePath(this.cwd, this.sessionId, this.createdAtMs);
  }

  private syncMockRegistry(): void {
    upsertMockSessionFromTransport({
      sessionId: this.sessionId,
      sessionName: this.sessionName,
      sessionFile: this.sessionFile,
      cwd: this.cwd,
      createdAtMs: this.createdAtMs,
      messages: this.messages,
      tree: this.tree,
      leafId: this.leafId,
      model: this.currentModel,
      inputTokens: this.totalInputTokens,
      outputTokens: this.totalOutputTokens,
      cacheReadTokens: this.totalCacheRead,
      contextTokens: this.contextTokens,
      totalCost: this.totalCost,
    });
  }

  private emit(record: PiRpcWireRecord): void {
    for (const cb of this.eventListeners) {
      cb(record);
    }
  }

  private emitStderr(line: string): void {
    for (const cb of this.stderrListeners) {
      cb(line);
    }
  }

  private schedule(fn: () => void, delayMs: number): void {
    const id = setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, delayMs);
    this.timers.add(id);
  }

  private clearTimers(): void {
    for (const id of this.timers) {
      clearTimeout(id);
    }
    this.timers.clear();
  }

  private currentStats(): SessionStats {
    const ctxWindow = this.currentModel.contextWindow;
    const pct = Math.min(100, Math.round((this.contextTokens / ctxWindow) * 1000) / 10);
    return {
      sessionId: this.sessionId,
      sessionFile: this.sessionFile,
      userMessages: this.messages.filter((m) => m.role === "user").length,
      assistantMessages: this.messages.filter((m) => m.role === "assistant").length,
      toolCalls: this.messages.reduce((acc, m) => {
        if (m.role !== "assistant" || !Array.isArray(m.content)) return acc;
        return acc + m.content.filter((b) => b.type === "toolCall").length;
      }, 0),
      toolResults: this.messages.filter((m) => m.role === "toolResult").length,
      totalMessages: this.messages.length,
      tokens: {
        input: this.totalInputTokens,
        output: this.totalOutputTokens,
        cacheRead: this.totalCacheRead,
        cacheWrite: 4_800,
        total: this.totalInputTokens + this.totalOutputTokens + this.totalCacheRead + 4_800,
      },
      cost: this.totalCost,
      contextUsage: {
        tokens: this.contextTokens,
        contextWindow: ctxWindow,
        percent: pct,
      },
    };
  }

  async connect(cwd: string, options?: TransportConnectOptions): Promise<void> {
    this.clearTimers();
    this.cwd = cwd;
    this.sessionFile = buildMockSessionFilePath(cwd, this.sessionId, this.createdAtMs);
    this.syncMockRegistry();
    this.emitStderr(`[mock-pi] RPC mode active (simulated) — cwd=${cwd}`);
    this.emitStderr(`[mock-pi] Loaded 4 models from local mock registry`);
    if (options?.selectedSkills !== undefined && options?.selectedSkills !== null) {
      const names = options.selectedSkills.map((p) => p.split("/").pop() || p);
      this.emitStderr(
        names.length > 0
          ? `[mock-pi] Active skills (${names.length}): ${names.join(", ")}`
          : `[mock-pi] Active skills: none (--no-skills)`
      );
    }

    // Play a short live streaming follow-up turn once on initial connect so the user
    // sees streaming deltas, blinking yellow indicator, and live bash completion immediately.
    if (!this.hasPlayedIntroStream) {
      this.hasPlayedIntroStream = true;
      this.schedule(() => {
        this.runIntroRecoveryTurn();
      }, 450);
    }
  }

  private runIntroRecoveryTurn(): void {
    if (this.isStreaming) return;
    this.isStreaming = true;
    const startedAt = Date.now();
    const callId = "call_mock_bash_fix_5";
    const usage = makeUsage(64_200, 480, 40_000);

    this.emit({ type: "agent_start" });
    this.emit({ type: "turn_start" });
    this.emit({
      type: "message_start",
      message: {
        role: "assistant",
        content: [],
        provider: this.currentModel.provider,
        model: this.currentModel.id,
        usage,
        stopReason: "pending",
        timestamp: startedAt,
      },
    });

    this.schedule(() => {
      this.emit({
        type: "message_update",
        usage,
        assistantMessageEvent: { type: "thinking_start", contentIndex: 0 },
      });
    }, 120);

    const thoughtChunks = [
      "The `cargo test` failure is simply because `line` was renamed to `buf`. ",
      "Binding `let line = String::from_utf8_lossy(&buf);` resolves the compile error cleanly.",
    ];
    thoughtChunks.forEach((delta, idx) => {
      this.schedule(() => {
        this.emit({
          type: "message_update",
          usage,
          assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta },
        });
      }, 240 + idx * 180);
    });

    this.schedule(() => {
      this.emit({
        type: "message_update",
        usage,
        assistantMessageEvent: {
          type: "thinking_end",
          contentIndex: 0,
          content: thoughtChunks.join(""),
        },
      });
      this.emit({
        type: "message_update",
        usage,
        assistantMessageEvent: { type: "text_start", contentIndex: 1 },
      });
    }, 640);

    const textChunks = [
      "Fixed the `String::from_utf8_lossy(&buf)` binding in `src-tauri/src/pi/io.rs` and re-ran the test suite.\n\n",
      "- **Framing**: Splits strictly on `0x0A` (`LF`), preserving `U+2028` / `U+2029`.\n",
      "- **Verification**: Re-running `cargo test --test jsonl_framing` now.",
    ];
    textChunks.forEach((delta, idx) => {
      this.schedule(() => {
        this.emit({
          type: "message_update",
          usage: makeUsage(64_200, 480 + (idx + 1) * 90, 40_000),
          assistantMessageEvent: { type: "text_delta", contentIndex: 1, delta },
        });
      }, 760 + idx * 220);
    });

    this.schedule(() => {
      this.emit({
        type: "message_update",
        usage: makeUsage(64_200, 820, 40_000),
        assistantMessageEvent: {
          type: "text_end",
          contentIndex: 1,
          content: textChunks.join(""),
        },
      });
      this.emit({
        type: "tool_execution_start",
        toolCallId: callId,
        toolName: "bash",
        args: { command: "cargo test --test jsonl_framing -- --nocapture" },
      });
    }, 1_450);

    this.schedule(() => {
      this.emit({
        type: "tool_execution_update",
        toolCallId: callId,
        toolName: "bash",
        args: { command: "cargo test --test jsonl_framing -- --nocapture" },
        partialResult: {
          content: [{ type: "text", text: "   Compiling luther v0.1.0\n    Finished `test` profile [unoptimized + debuginfo] in 0.84s\n     Running tests/jsonl_framing.rs" }],
        },
      });
    }, 1_850);

    this.schedule(() => {
      const finalOut =
        "   Compiling luther v0.1.0\n    Finished `test` profile [unoptimized + debuginfo] in 0.84s\n     Running tests/jsonl_framing.rs\n\nrunning 1 test\ntest preserves_unicode_line_separators_inside_json_record ... ok\n\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured";
      this.emit({
        type: "tool_execution_end",
        toolCallId: callId,
        toolName: "bash",
        isError: false,
        durationMs: 920,
        result: {
          content: [{ type: "text", text: finalOut }],
          structuredContent: { exit_code: 0, truncated: false },
          details: { exitCode: 0 },
        },
      });

      const finalMsg: AssistantMessage = {
        role: "assistant",
        content: [
          { type: "thinking", thinking: thoughtChunks.join("") },
          { type: "text", text: textChunks.join("") },
          {
            type: "toolCall",
            id: callId,
            name: "bash",
            arguments: { command: "cargo test --test jsonl_framing -- --nocapture" },
          },
        ],
        provider: this.currentModel.provider,
        model: this.currentModel.id,
        usage: makeUsage(64_200, 960, 40_000),
        stopReason: "stop",
        timestamp: startedAt,
        durationMs: 2_380,
      };
      this.messages.push(finalMsg);

      this.isStreaming = false;
      this.emit({ type: "message_end", message: finalMsg });
      this.emit({ type: "turn_end", message: finalMsg, toolResults: [] });
      this.emit({ type: "agent_end", messages: [finalMsg], willRetry: false });
      this.emit({ type: "agent_settled", aborted: false });
      this.emitStderr("[mock-pi] Turn settled — exit_code=0");
      this.syncMockRegistry();
    }, 2_350);
  }

  private appendTreeNode(role: "user" | "assistant", summary: string): void {
    const newId = `entry_mock_${Date.now()}_${this.turnSeq++}`;
    const node: SessionTreeNode = {
      entry: {
        type: "message",
        id: newId,
        parentId: this.leafId,
        timestamp: new Date().toISOString(),
        message:
          role === "user"
            ? { role: "user", content: summary, timestamp: Date.now() }
            : {
                role: "assistant",
                content: [{ type: "text", text: summary }],
                usage: makeUsage(12_000, 640),
                stopReason: "stop",
                timestamp: Date.now(),
              },
      },
      label: role === "assistant" ? "HEAD" : undefined,
      children: [],
    };

    const attach = (nodes: SessionTreeNode[]): boolean => {
      for (const n of nodes) {
        if (n.label === "HEAD") {
          n.label = undefined;
        }
        if (n.entry.id === this.leafId) {
          n.children.push(node);
          return true;
        }
        if (attach(n.children)) return true;
      }
      return false;
    };

    if (!this.leafId || !attach(this.tree)) {
      this.tree.push(node);
    }
    this.leafId = newId;
  }

  private runPromptSimulation(promptText: string): void {
    this.isStreaming = true;
    const now = Date.now();
    const userMsg: AgentMessage = {
      role: "user",
      content: promptText,
      timestamp: now,
    };
    this.messages.push(userMsg);
    this.appendTreeNode("user", promptText.slice(0, 64));

    const toolIdRead = `call_sim_read_${now}`;
    const toolIdEdit = `call_sim_edit_${now}`;
    const usageStart = makeUsage(14_500, 120, 8_000);

    this.emit({ type: "agent_start" });
    this.emit({ type: "turn_start" });
    this.emit({ type: "message_start", message: userMsg });
    this.emit({ type: "message_end", message: userMsg });

    this.emit({
      type: "message_start",
      message: {
        role: "assistant",
        content: [],
        provider: this.currentModel.provider,
        model: this.currentModel.id,
        usage: usageStart,
        stopReason: "pending",
        timestamp: now + 20,
      },
    });

    const thought = `Analyzing prompt: "${promptText.slice(0, 80)}". Checking workspace context via read tool before proposing minimal diff.`;
    this.schedule(() => {
      this.emit({
        type: "message_update",
        usage: usageStart,
        assistantMessageEvent: { type: "thinking_start", contentIndex: 0 },
      });
      this.emit({
        type: "message_update",
        usage: usageStart,
        assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: thought },
      });
      this.emit({
        type: "message_update",
        usage: usageStart,
        assistantMessageEvent: { type: "thinking_end", contentIndex: 0, content: thought },
      });
      this.emit({
        type: "message_update",
        usage: usageStart,
        assistantMessageEvent: { type: "text_start", contentIndex: 1 },
      });
    }, 180);

    const replyChunks = [
      `Received in **MOCK RPC MODE**:\n\n> ${promptText.replace(/\n/g, "\n> ")}\n\n`,
      "Streaming token deltas are merged directly into this assistant message by `contentIndex`.\n\n",
      "```ts\nconst cmd: RpcCommand = {\n  type: \"prompt\",\n  message: \"Inspect Bauhaus telemetry\",\n};\n```\n",
    ];

    replyChunks.forEach((delta, idx) => {
      this.schedule(() => {
        this.emit({
          type: "message_update",
          usage: makeUsage(14_500, 160 + (idx + 1) * 140, 8_000),
          assistantMessageEvent: { type: "text_delta", contentIndex: 1, delta },
        });
      }, 360 + idx * 240);
    });

    this.schedule(() => {
      this.emit({
        type: "message_update",
        usage: makeUsage(14_500, 620, 8_000),
        assistantMessageEvent: { type: "text_end", contentIndex: 1, content: replyChunks.join("") },
      });
      this.emit({
        type: "tool_execution_start",
        toolCallId: toolIdRead,
        toolName: "read",
        args: { path: "src/App.tsx", offset: 1, limit: 30 },
      });
    }, 1_120);

    this.schedule(() => {
      this.emit({
        type: "tool_execution_end",
        toolCallId: toolIdRead,
        toolName: "read",
        isError: false,
        durationMs: 18,
        result: {
          content: [
            {
              type: "text",
              text: "1: import { useEffect } from \"react\";\n2: import { HeaderBar } from \"./components/header/HeaderBar\";\n3: // Bauhaus 1923 Asymmetric Modular Grid layout",
            },
          ],
        },
      });
      this.emit({
        type: "tool_execution_start",
        toolCallId: toolIdEdit,
        toolName: "edit",
        args: { path: "src/styles/index.css", edits: [] },
      });
    }, 1_550);

    this.schedule(() => {
      const simPatch = `--- a/src/styles/index.css\n+++ b/src/styles/index.css\n@@ -1,4 +1,5 @@\n :root {\n-  --grid-border: 1px solid #111111;\n+  --grid-border: 2px solid #111111;\n+  --canvas-bg: #F3EFE2;\n }`;
      this.emit({
        type: "tool_execution_end",
        toolCallId: toolIdEdit,
        toolName: "edit",
        isError: false,
        durationMs: 42,
        result: {
          content: [{ type: "text", text: "Edited src/styles/index.css" }],
          details: { diff: simPatch, patch: simPatch, firstChangedLine: 2 },
        },
      });

      this.totalInputTokens += 14_500;
      this.totalOutputTokens += 780;
      this.contextTokens = Math.min(this.currentModel.contextWindow, this.contextTokens + 15_280);
      this.totalCost = Math.round((this.totalCost + 0.055) * 1000) / 1000;

      const finalMsg: AssistantMessage = {
        role: "assistant",
        content: [
          { type: "thinking", thinking: thought },
          { type: "text", text: replyChunks.join("") },
          { type: "toolCall", id: toolIdRead, name: "read", arguments: { path: "src/App.tsx", offset: 1, limit: 30 } },
          { type: "toolCall", id: toolIdEdit, name: "edit", arguments: { path: "src/styles/index.css", edits: [] } },
        ],
        provider: this.currentModel.provider,
        model: this.currentModel.id,
        usage: makeUsage(14_500, 780, 8_000),
        stopReason: "stop",
        timestamp: now + 20,
        durationMs: 1_960,
      };
      this.messages.push(finalMsg);
      this.appendTreeNode("assistant", `Mock response (${this.currentModel.name})`);

      this.isStreaming = false;
      this.emit({ type: "message_end", message: finalMsg });
      this.emit({ type: "turn_end", message: finalMsg, toolResults: [] });
      this.emit({ type: "agent_end", messages: [finalMsg], willRetry: false });
      this.emit({ type: "agent_settled", aborted: false });
      this.emitStderr(`[mock-pi] Completed prompt (${this.contextTokens} ctx tokens)`);
      this.syncMockRegistry();
    }, 2_050);
  }

  async send(cmd: RpcCommand | RpcExtensionUIResponse): Promise<void> {
    if (cmd.type === "extension_ui_response") {
      return;
    }

    const id = cmd.id;
    switch (cmd.type) {
      case "get_state":
        this.emit({
          id,
          type: "response",
          command: "get_state",
          success: true,
          data: {
            model: this.currentModel,
            thinkingLevel: this.thinkingLevel,
            isStreaming: this.isStreaming,
            isCompacting: false,
            steeringMode: "one-at-a-time",
            followUpMode: "one-at-a-time",
            sessionFile: this.sessionFile,
            sessionId: this.sessionId,
            sessionName: this.sessionName ?? undefined,
            autoCompactionEnabled: true,
            messageCount: this.messages.length,
            pendingMessageCount: 0,
          },
        });
        return;

      case "get_available_models":
        this.emit({
          id,
          type: "response",
          command: "get_available_models",
          success: true,
          data: { models: MOCK_MODELS },
        });
        return;

      case "set_model": {
        const found = MOCK_MODELS.find(
          (m) => m.provider === cmd.provider && m.id === cmd.modelId
        );
        if (!found) {
          this.emit({
            id,
            type: "response",
            command: "set_model",
            success: false,
            error: `Model not found: ${cmd.provider}/${cmd.modelId}`,
          });
          return;
        }
        this.currentModel = found;
        this.emit({
          id,
          type: "response",
          command: "set_model",
          success: true,
          data: found,
        });
        this.emitStderr(`[mock-pi] Switched model to ${found.provider}/${found.id}`);
        return;
      }

      case "set_thinking_level": {
        this.thinkingLevel = cmd.level;
        this.emit({
          id,
          type: "response",
          command: "set_thinking_level",
          success: true,
        });
        this.emit({
          type: "thinking_level_changed",
          level: cmd.level,
        });
        return;
      }

      case "get_session_stats":
        this.emit({
          id,
          type: "response",
          command: "get_session_stats",
          success: true,
          data: this.currentStats(),
        });
        return;

      case "get_tree":
        this.emit({
          id,
          type: "response",
          command: "get_tree",
          success: true,
          data: { tree: structuredClone(this.tree), leafId: this.leafId },
        });
        return;

      case "get_messages":
        this.emit({
          id,
          type: "response",
          command: "get_messages",
          success: true,
          data: { messages: structuredClone(this.messages) },
        });
        return;

      case "prompt": {
        if (this.isStreaming && !cmd.streamingBehavior) {
          this.emit({
            id,
            type: "response",
            command: "prompt",
            success: false,
            error: "Agent is already streaming. Specify streamingBehavior ('steer' or 'followUp').",
          });
          return;
        }
        this.emit({
          id,
          type: "response",
          command: "prompt",
          success: true,
          data: { disposition: "started" },
        });
        this.runPromptSimulation(cmd.message);
        return;
      }

      case "abort": {
        this.clearTimers();
        const wasStreaming = this.isStreaming;
        this.isStreaming = false;
        this.emit({ id, type: "response", command: "abort", success: true });
        if (wasStreaming) {
          const abortedMsg: AssistantMessage = {
            role: "assistant",
            content: [{ type: "text", text: "[Generation aborted by user]" }],
            provider: this.currentModel.provider,
            model: this.currentModel.id,
            usage: makeUsage(0, 0),
            stopReason: "aborted",
            errorMessage: "Aborted",
            timestamp: Date.now(),
          };
          this.emit({ type: "message_end", message: abortedMsg });
          this.emit({ type: "agent_end", messages: [abortedMsg], willRetry: false });
          this.emit({ type: "agent_settled", aborted: true });
          this.emitStderr("[mock-pi] Active run aborted via RPC abort command");
        }
        return;
      }

      case "new_session": {
        this.clearTimers();
        this.isStreaming = false;
        this.createdAtMs = Date.now();
        this.sessionId = `sess-${Math.random().toString(36).slice(2, 10)}`;
        this.sessionName = "untitled-session";
        this.sessionFile = buildMockSessionFilePath(this.cwd, this.sessionId, this.createdAtMs);
        this.messages = [];
        this.tree = [];
        this.leafId = null;
        this.totalInputTokens = 0;
        this.totalOutputTokens = 0;
        this.totalCacheRead = 0;
        this.contextTokens = 0;
        this.totalCost = 0;
        this.syncMockRegistry();
        this.emit({
          id,
          type: "response",
          command: "new_session",
          success: true,
          data: { cancelled: false },
        });
        this.emitStderr(`[mock-pi] Started new session ${this.sessionId}`);
        return;
      }

      case "switch_session": {
        const rec = getMockSessionRecord(cmd.sessionPath);
        if (!rec) {
          this.emit({
            id,
            type: "response",
            command: "switch_session",
            success: false,
            error: `Session file not found: ${cmd.sessionPath}`,
          });
          return;
        }
        this.clearTimers();
        this.hasPlayedIntroStream = true;
        this.isStreaming = false;
        this.sessionId = rec.summary.id;
        this.sessionName = rec.summary.name;
        this.sessionFile = rec.summary.filePath;
        this.messages = structuredClone(rec.messages);
        this.tree = structuredClone(rec.tree);
        this.leafId = rec.leafId;
        this.totalInputTokens = rec.inputTokens;
        this.totalOutputTokens = rec.outputTokens;
        this.totalCacheRead = rec.cacheReadTokens;
        this.contextTokens = rec.contextTokens;
        this.totalCost = rec.totalCost;
        const matchedModel = MOCK_MODELS.find(
          (m) =>
            (rec.modelProvider ? m.provider === rec.modelProvider : true) &&
            m.id === rec.modelId
        );
        if (matchedModel) {
          this.currentModel = matchedModel;
        }
        this.emit({
          id,
          type: "response",
          command: "switch_session",
          success: true,
          data: { cancelled: false },
        });
        this.emitStderr(`[mock-pi] Switched session to ${this.sessionId}`);
        return;
      }

      default:
        this.emit({
          id,
          type: "response",
          command: cmd.type,
          success: true,
        } as PiRpcWireRecord);
    }
  }

  onEvent(cb: (event: PiRpcWireRecord) => void): () => void {
    this.eventListeners.add(cb);
    return () => {
      this.eventListeners.delete(cb);
    };
  }

  onStderr(cb: (line: string) => void): () => void {
    this.stderrListeners.add(cb);
    return () => {
      this.stderrListeners.delete(cb);
    };
  }

  async disconnect(): Promise<void> {
    this.clearTimers();
    this.isStreaming = false;
  }
}
