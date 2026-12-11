import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { load as loadStore } from "@tauri-apps/plugin-store";
import { create } from "zustand";
import { MockTransport } from "../pi/mockTransport";
import type {
  AgentMessage,
  AssistantContentBlock,
  AssistantMessage,
  ImageContent,
  PiExitPayload,
  PiModel,
  PiPathInfo,
  PiRpcWireRecord,
  PiStatusPayload,
  RpcCommand,
  SessionStats,
  SessionTreeNode,
  SkillInfo,
  SkillsListPayload,
  ThinkingLevel,
  ToolCall,
  ToolResultMessage,
  Usage,
} from "../pi/protocol";
import { TauriTransport } from "../pi/tauriTransport";
import { isTauriRuntime, type PiTransport, type TransportMode } from "../pi/transport";
import { extractTextFromToolContent, isImageFilePath } from "../utils/pathFormat";
import { useLayoutStore } from "./useLayoutStore";

const RECENT_CWDS_STORAGE_KEY = "luther_recent_cwds";
const SKILLS_DIR_STORAGE_KEY = "luther_skills_dir";
const SELECTED_SKILLS_STORAGE_KEY = "luther_selected_skills";
const DEFAULT_SKILLS_DIR = "~/.agents/skills";
const SETTINGS_STORE_FILE = "luther-settings.json";

const MOCK_SKILLS: SkillInfo[] = [
  {
    id: "design-taste-frontend",
    name: "design-taste-frontend",
    description: "Anti-slop frontend design system and editorial finish gate.",
    path: "~/.agents/skills/design-taste-frontend",
  },
  {
    id: "find-skills",
    name: "find-skills",
    description: "Discover and install agent skills.",
    path: "~/.agents/skills/find-skills",
  },
  {
    id: "frontend-design",
    name: "frontend-design",
    description: "Distinctive, intentional visual design guidance for UI.",
    path: "~/.agents/skills/frontend-design",
  },
  {
    id: "humanizer",
    name: "humanizer",
    description: "Rewrite AI-sounding prose so it reads naturally.",
    path: "~/.agents/skills/humanizer",
  },
  {
    id: "swiftui-expert-skill",
    name: "swiftui-expert-skill",
    description: "SwiftUI architecture, state, layout, and performance best practices.",
    path: "~/.agents/skills/swiftui-expert-skill",
  },
  {
    id: "tasteboard",
    name: "tasteboard",
    description: "Turn visual references into single-file interactive design boards.",
    path: "~/.agents/skills/tasteboard",
  },
];

export type ConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "streaming"
  | "error"
  | "not_found"
  | "exited";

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

export interface StderrLogEntry {
  id: number;
  timestamp: string;
  line: string;
}

interface PiStoreState {
  connectionStatus: ConnectionStatus;
  transportMode: TransportMode;
  tauriAvailable: boolean;
  piNotFound: boolean;
  piPathInfo: PiPathInfo | null;

  cwd: string;
  recentCwds: string[];
  sessionId: string | null;
  sessionName: string | null;
  sessionFile: string | null;

  models: PiModel[];
  currentModel: PiModel | null;
  thinkingLevel: ThinkingLevel;
  isStreaming: boolean;

  skillsDir: string;
  resolvedSkillsDir: string;
  availableSkills: SkillInfo[];
  selectedSkillPaths: string[] | null;

  messages: ChatMessage[];
  toolCalls: Record<string, ToolCallRecord>;
  sessionTree: SessionTreeNode[];
  leafId: string | null;
  stats: SessionStats | null;

  stderrLogs: StderrLogEntry[];
  processExitInfo: PiExitPayload | null;
  rpcError: string | null;

  sidebarOpen: boolean;
  logsOpen: boolean;
  settingsOpen: boolean;

  bootstrap: () => Promise<void>;
  connect: (cwd: string, mode?: TransportMode) => Promise<void>;
  switchMode: (mode: TransportMode) => Promise<void>;
  switchCwd: (newCwd: string) => Promise<void>;
  sendPrompt: (text: string, attachedPaths: string[]) => Promise<void>;
  abort: () => Promise<void>;
  newSession: () => Promise<void>;
  selectModel: (provider: string, modelId: string) => Promise<void>;
  restartPi: () => Promise<void>;
  setCustomPiPath: (path: string | null) => Promise<void>;
  refreshSkills: () => Promise<void>;
  setSkillsDir: (dir: string) => Promise<void>;
  applySelectedSkills: (paths: string[] | null) => Promise<void>;
  useMockModeFromEmptyState: () => Promise<void>;
  clearRpcError: () => void;
  toggleSidebar: () => void;
  toggleLogs: () => void;
  setSettingsOpen: (open: boolean) => void;
}

let activeTransport: PiTransport | null = null;
let transportCleanupFns: Array<() => void> = [];
let cmdSeq = 1;
let logSeq = 1;
let activeStreamingMsgId: string | null = null;

function nextReqId(prefix: string): string {
  return `${prefix}-${cmdSeq++}`;
}

async function loadRecentCwds(): Promise<string[]> {
  if (isTauriRuntime()) {
    try {
      const store = await loadStore(SETTINGS_STORE_FILE);
      const saved = await store.get<string[]>(RECENT_CWDS_STORAGE_KEY);
      if (Array.isArray(saved)) {
        return saved.filter((x): x is string => typeof x === "string").slice(0, 5);
      }
    } catch {
      // Fall back to localStorage below
    }
  }
  try {
    const raw = localStorage.getItem(RECENT_CWDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
  } catch {
    return [];
  }
}

async function saveRecentCwds(cwds: string[]): Promise<void> {
  const trimmed = cwds.slice(0, 5);
  try {
    localStorage.setItem(RECENT_CWDS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota
  }
  if (isTauriRuntime()) {
    try {
      const store = await loadStore(SETTINGS_STORE_FILE);
      await store.set(RECENT_CWDS_STORAGE_KEY, trimmed);
      await store.save();
    } catch {
      // ignore store error
    }
  }
}

async function loadSkillsConfig(): Promise<{
  skillsDir: string;
  selectedSkillPaths: string[] | null;
}> {
  let skillsDir = DEFAULT_SKILLS_DIR;
  let selectedSkillPaths: string[] | null = null;

  if (isTauriRuntime()) {
    try {
      const store = await loadStore(SETTINGS_STORE_FILE);
      const savedDir = await store.get<string>(SKILLS_DIR_STORAGE_KEY);
      if (typeof savedDir === "string" && savedDir.trim()) {
        skillsDir = savedDir.trim();
      }
      const savedSelected = await store.get<string[] | null>(SELECTED_SKILLS_STORAGE_KEY);
      if (Array.isArray(savedSelected)) {
        selectedSkillPaths = savedSelected.filter((x): x is string => typeof x === "string");
      }
      return { skillsDir, selectedSkillPaths };
    } catch {
      // Fall back to localStorage below
    }
  }

  try {
    const rawDir = localStorage.getItem(SKILLS_DIR_STORAGE_KEY);
    if (rawDir && rawDir.trim()) {
      skillsDir = rawDir.trim();
    }
    const rawSelected = localStorage.getItem(SELECTED_SKILLS_STORAGE_KEY);
    if (rawSelected !== null) {
      const parsed = JSON.parse(rawSelected);
      if (Array.isArray(parsed)) {
        selectedSkillPaths = parsed.filter((x): x is string => typeof x === "string");
      }
    }
  } catch {
    // ignore storage errors
  }

  return { skillsDir, selectedSkillPaths };
}

async function saveSkillsDir(dir: string): Promise<void> {
  const normalized = dir.trim() || DEFAULT_SKILLS_DIR;
  try {
    localStorage.setItem(SKILLS_DIR_STORAGE_KEY, normalized);
  } catch {
    // ignore
  }
  if (isTauriRuntime()) {
    try {
      const store = await loadStore(SETTINGS_STORE_FILE);
      await store.set(SKILLS_DIR_STORAGE_KEY, normalized);
      await store.save();
    } catch {
      // ignore
    }
  }
}

async function saveSelectedSkills(paths: string[] | null): Promise<void> {
  try {
    if (paths === null) {
      localStorage.removeItem(SELECTED_SKILLS_STORAGE_KEY);
    } else {
      localStorage.setItem(SELECTED_SKILLS_STORAGE_KEY, JSON.stringify(paths));
    }
  } catch {
    // ignore
  }
  if (isTauriRuntime()) {
    try {
      const store = await loadStore(SETTINGS_STORE_FILE);
      if (paths === null) {
        await store.delete(SELECTED_SKILLS_STORAGE_KEY);
      } else {
        await store.set(SELECTED_SKILLS_STORAGE_KEY, paths);
      }
      await store.save();
    } catch {
      // ignore
    }
  }
}

function extractExitCode(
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

function extractDiffText(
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

function normalizeHistoryMessages(rawMessages: AgentMessage[]): {
  messages: ChatMessage[];
  toolCalls: Record<string, ToolCallRecord>;
} {
  const messages: ChatMessage[] = [];
  const toolCalls: Record<string, ToolCallRecord> = {};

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
        id: `hist-user-${index}-${ts}`,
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
        id: `hist-asst-${index}-${ts}`,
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
    }
  });

  return { messages, toolCalls };
}

function sendQuiet(cmd: RpcCommand): void {
  if (!activeTransport) return;
  void activeTransport.send(cmd).catch((err) => {
    const msg = err instanceof Error ? err.message : String(err);
    usePiStore.setState({ rpcError: msg });
  });
}

function refreshSessionTelemetry(): void {
  sendQuiet({ id: nextReqId("stats"), type: "get_session_stats" });
  sendQuiet({ id: nextReqId("tree"), type: "get_tree" });
  sendQuiet({ id: nextReqId("state"), type: "get_state" });
}

export const usePiStore = create<PiStoreState>((set, get) => ({
  connectionStatus: "idle",
  transportMode: "mock",
  tauriAvailable: false,
  piNotFound: false,
  piPathInfo: null,

  cwd: "/Users/bauhaus/workspace/pi-desk",
  recentCwds: ["/Users/bauhaus/workspace/pi-desk"],
  sessionId: null,
  sessionName: null,
  sessionFile: null,

  models: [],
  currentModel: null,
  thinkingLevel: "medium",
  isStreaming: false,

  skillsDir: DEFAULT_SKILLS_DIR,
  resolvedSkillsDir: DEFAULT_SKILLS_DIR,
  availableSkills: [],
  selectedSkillPaths: null,

  messages: [],
  toolCalls: {},
  sessionTree: [],
  leafId: null,
  stats: null,

  stderrLogs: [],
  processExitInfo: null,
  rpcError: null,

  sidebarOpen: useLayoutStore.getState().primarySidebarOpen,
  logsOpen:
    useLayoutStore.getState().bottomPanelOpen &&
    useLayoutStore.getState().bottomPanelTab === "log",
  settingsOpen: false,

  bootstrap: async () => {
    const tauri = isTauriRuntime();
    const [recent, skillsCfg] = await Promise.all([loadRecentCwds(), loadSkillsConfig()]);
    set({
      tauriAvailable: tauri,
      skillsDir: skillsCfg.skillsDir,
      selectedSkillPaths: skillsCfg.selectedSkillPaths,
    });
    await get().refreshSkills();

    if (tauri) {
      // Listen for native menu events and pi_not_found emitted by Rust startup
      void listen<string>("luther-menu-action", (ev) => {
        const layout = useLayoutStore.getState();
        switch (ev.payload) {
          case "open-settings":
            set({ settingsOpen: true });
            break;
          case "toggle-sidebar":
            layout.togglePrimarySidebar();
            break;
          case "toggle-logs":
            layout.toggleBottomPanelTab("log");
            break;
          case "toggle-bottom-panel":
            layout.toggleBottomPanel();
            break;
          case "toggle-secondary-sidebar":
            layout.toggleSecondarySidebar();
            break;
          case "open-explorer":
            layout.openExplorer();
            break;
          case "toggle-terminal":
            layout.toggleBottomPanelTab("terminal");
            break;
          default:
            break;
        }
      });
      void listen<PiPathInfo>("pi_not_found", (ev) => {
        set({
          piNotFound: true,
          piPathInfo: ev.payload,
          connectionStatus: "not_found",
        });
      });

      let initialCwd = recent[0];
      if (!initialCwd) {
        try {
          initialCwd = await invoke<string>("get_default_cwd");
        } catch {
          initialCwd = "/Users";
        }
      }
      const mergedRecent = [initialCwd, ...recent.filter((p) => p !== initialCwd)].slice(0, 5);
      await saveRecentCwds(mergedRecent);
      set({ cwd: initialCwd, recentCwds: mergedRecent });

      try {
        const [status, pathInfo] = await Promise.all([
          invoke<PiStatusPayload>("get_pi_status"),
          invoke<PiPathInfo>("resolve_pi_path"),
        ]);
        set({ piPathInfo: pathInfo });

        if (status.status === "not_found") {
          set({
            piNotFound: true,
            transportMode: "mock",
            connectionStatus: "not_found",
          });
          return;
        }

        await get().connect(initialCwd, "tauri");
        return;
      } catch (err) {
        set({
          rpcError: `Tauri probe failed, falling back to Mock mode: ${String(err)}`,
        });
      }
    }

    // Browser preview or Tauri fallback -> auto-select Mock mode
    const fallbackCwd = recent[0] ?? "/Users/bauhaus/workspace/pi-desk";
    const mergedRecent = [fallbackCwd, ...recent.filter((p) => p !== fallbackCwd)].slice(0, 5);
    set({ cwd: fallbackCwd, recentCwds: mergedRecent });
    await get().connect(fallbackCwd, "mock");
  },

  connect: async (cwd: string, requestedMode?: TransportMode) => {
    const mode = requestedMode ?? get().transportMode;

    // Tear down any previous transport cleanly
    for (const fn of transportCleanupFns) {
      fn();
    }
    transportCleanupFns = [];
    if (activeTransport) {
      await activeTransport.disconnect();
      activeTransport = null;
    }
    activeStreamingMsgId = null;

    set({
      transportMode: mode,
      cwd,
      connectionStatus: "connecting",
      processExitInfo: null,
      rpcError: null,
      isStreaming: false,
      piNotFound: false,
    });

    const transport: PiTransport =
      mode === "tauri" ? new TauriTransport() : new MockTransport();
    activeTransport = transport;

    const handleWireRecord = (record: PiRpcWireRecord) => {
      switch (record.type) {
        case "response": {
          if (!record.success) {
            set({ rpcError: `[${record.command}] ${record.error}` });
            return;
          }
          switch (record.command) {
            case "get_state": {
              const st = record.data;
              set((prev) => ({
                sessionId: st.sessionId,
                sessionName: st.sessionName ?? null,
                sessionFile: st.sessionFile ?? null,
                currentModel: st.model ?? prev.currentModel,
                thinkingLevel: st.thinkingLevel,
                isStreaming: st.isStreaming,
                connectionStatus: st.isStreaming ? "streaming" : "connected",
              }));
              break;
            }
            case "get_available_models": {
              set({ models: record.data.models });
              break;
            }
            case "set_model": {
              set({ currentModel: record.data });
              sendQuiet({ id: nextReqId("stats"), type: "get_session_stats" });
              break;
            }
            case "get_session_stats": {
              set({ stats: record.data });
              break;
            }
            case "get_tree": {
              set({
                sessionTree: record.data.tree,
                leafId: record.data.leafId,
              });
              break;
            }
            case "get_messages": {
              const normalized = normalizeHistoryMessages(record.data.messages);
              set({
                messages: normalized.messages,
                toolCalls: normalized.toolCalls,
              });
              break;
            }
            case "new_session": {
              if (!record.data.cancelled) {
                activeStreamingMsgId = null;
                set({
                  messages: [],
                  toolCalls: {},
                  sessionTree: [],
                  leafId: null,
                  isStreaming: false,
                  connectionStatus: "connected",
                });
                refreshSessionTelemetry();
                sendQuiet({ id: nextReqId("msgs"), type: "get_messages" });
              }
              break;
            }
            default:
              break;
          }
          break;
        }

        case "agent_start": {
          set({ isStreaming: true, connectionStatus: "streaming", rpcError: null });
          break;
        }

        case "agent_settled": {
          activeStreamingMsgId = null;
          set((s) => ({
            isStreaming: false,
            connectionStatus: s.processExitInfo ? "exited" : "connected",
            messages: s.messages.map((m) =>
              m.isStreaming ? { ...m, isStreaming: false } : m
            ),
          }));
          refreshSessionTelemetry();
          break;
        }

        case "agent_end": {
          if (!record.willRetry) {
            refreshSessionTelemetry();
          }
          break;
        }

        case "message_start": {
          const msg = record.message;
          const ts = typeof msg.timestamp === "number" ? msg.timestamp : Date.now();
          if (msg.role === "user") {
            const blocks: UiContentBlock[] = [];
            const images: ImageContent[] = [];
            if (typeof msg.content === "string") {
              blocks.push({ type: "text", text: msg.content });
            } else if (Array.isArray(msg.content)) {
              for (const c of msg.content) {
                if (c.type === "text") blocks.push({ type: "text", text: c.text });
                if (c.type === "image") images.push(c);
              }
            }
            set((s) => {
              // Avoid duplicating an identical user message already appended
              const last = s.messages[s.messages.length - 1];
              const nextText = blocks.map((b) => b.text ?? "").join("");
              const lastText = last?.blocks.map((b) => b.text ?? "").join("");
              if (last && last.role === "user" && lastText === nextText && Math.abs(ts - last.timestamp) < 5000) {
                return s;
              }
              return {
                messages: [
                  ...s.messages,
                  {
                    id: `user-${ts}-${Math.random().toString(36).slice(2, 7)}`,
                    role: "user",
                    blocks,
                    images: images.length > 0 ? images : undefined,
                    timestamp: ts,
                  },
                ],
              };
            });
          } else if (msg.role === "assistant") {
            const aMsg = msg as AssistantMessage;
            const id = `asst-${ts}-${Math.random().toString(36).slice(2, 7)}`;
            activeStreamingMsgId = id;
            set((s) => ({
              isStreaming: true,
              connectionStatus: "streaming",
              messages: [
                ...s.messages,
                {
                  id,
                  role: "assistant",
                  blocks: [],
                  timestamp: ts,
                  isStreaming: true,
                  model: aMsg.model,
                  usage: aMsg.usage,
                },
              ],
            }));
          }
          break;
        }

        case "message_update": {
          const ev = record.assistantMessageEvent;
          set((s) => {
            let targetId = activeStreamingMsgId;
            let messages = [...s.messages];

            // Ensure there is an active streaming assistant message to merge deltas into
            let idx = targetId ? messages.findIndex((m) => m.id === targetId) : -1;
            if (idx === -1) {
              targetId = `asst-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
              activeStreamingMsgId = targetId;
              messages.push({
                id: targetId,
                role: "assistant",
                blocks: [],
                timestamp: Date.now(),
                isStreaming: true,
              });
              idx = messages.length - 1;
            }

            const current = messages[idx];
            const blocks = [...current.blocks];
            const ensureBlock = (contentIndex: number, type: UiContentBlock["type"]) => {
              while (blocks.length <= contentIndex) {
                blocks.push({ type: "text", text: "" });
              }
              if (blocks[contentIndex].type !== type) {
                blocks[contentIndex] =
                  type === "thinking"
                    ? { type: "thinking", thinking: "" }
                    : type === "toolCall"
                      ? { type: "toolCall", toolCallId: "", toolName: "", toolArgs: {} }
                      : { type: "text", text: "" };
              }
            };

            switch (ev.type) {
              case "thinking_start":
                ensureBlock(ev.contentIndex, "thinking");
                break;
              case "thinking_delta":
                ensureBlock(ev.contentIndex, "thinking");
                blocks[ev.contentIndex] = {
                  ...blocks[ev.contentIndex],
                  thinking: (blocks[ev.contentIndex].thinking ?? "") + ev.delta,
                };
                break;
              case "thinking_end":
                ensureBlock(ev.contentIndex, "thinking");
                blocks[ev.contentIndex] = {
                  ...blocks[ev.contentIndex],
                  thinking: ev.content,
                };
                break;
              case "text_start":
                ensureBlock(ev.contentIndex, "text");
                break;
              case "text_delta":
                ensureBlock(ev.contentIndex, "text");
                blocks[ev.contentIndex] = {
                  ...blocks[ev.contentIndex],
                  text: (blocks[ev.contentIndex].text ?? "") + ev.delta,
                };
                break;
              case "text_end":
                ensureBlock(ev.contentIndex, "text");
                blocks[ev.contentIndex] = {
                  ...blocks[ev.contentIndex],
                  text: ev.content,
                };
                break;
              case "toolcall_start":
                ensureBlock(ev.contentIndex, "toolCall");
                blocks[ev.contentIndex] = {
                  type: "toolCall",
                  toolCallId: ev.id ?? "",
                  toolName: ev.toolName ?? "",
                  toolArgs: {},
                };
                break;
              case "toolcall_end": {
                const tc: ToolCall = ev.toolCall;
                ensureBlock(ev.contentIndex, "toolCall");
                blocks[ev.contentIndex] = {
                  type: "toolCall",
                  toolCallId: tc.id,
                  toolName: tc.name,
                  toolArgs: tc.arguments ?? {},
                };
                break;
              }
              default:
                break;
            }

            messages[idx] = {
              ...current,
              blocks,
              usage: record.usage ?? current.usage,
            };

            return { messages };
          });
          break;
        }

        case "message_end": {
          const msg = record.message;
          if (msg.role === "assistant") {
            const aMsg = msg as AssistantMessage;
            const finalBlocks: UiContentBlock[] = (Array.isArray(aMsg.content) ? aMsg.content : []).map(
              (part): UiContentBlock => {
                if (part.type === "thinking") {
                  return { type: "thinking", thinking: part.thinking };
                }
                if (part.type === "toolCall") {
                  return {
                    type: "toolCall",
                    toolCallId: part.id,
                    toolName: part.name,
                    toolArgs: part.arguments ?? {},
                  };
                }
                return { type: "text", text: part.text };
              }
            );

            set((s) => {
              const targetId = activeStreamingMsgId;
              const messages = [...s.messages];
              const idx = targetId ? messages.findIndex((m) => m.id === targetId) : -1;
              if (idx !== -1) {
                messages[idx] = {
                  ...messages[idx],
                  blocks: finalBlocks.length > 0 ? finalBlocks : messages[idx].blocks,
                  isStreaming: false,
                  stopReason: aMsg.stopReason,
                  errorMessage: aMsg.errorMessage,
                  model: aMsg.model ?? messages[idx].model,
                  usage: aMsg.usage ?? messages[idx].usage,
                };
              } else {
                messages.push({
                  id: `asst-end-${Date.now()}`,
                  role: "assistant",
                  blocks: finalBlocks,
                  timestamp: aMsg.timestamp ?? Date.now(),
                  isStreaming: false,
                  stopReason: aMsg.stopReason,
                  errorMessage: aMsg.errorMessage,
                  model: aMsg.model,
                  usage: aMsg.usage,
                });
              }
              return { messages };
            });
            activeStreamingMsgId = null;
          }
          break;
        }

        case "tool_execution_start": {
          set((s) => {
            const nextTool: ToolCallRecord = {
              toolCallId: record.toolCallId,
              toolName: record.toolName,
              args: record.args ?? {},
              status: "running",
              outputText: "",
              diffText: extractDiffText(record.toolName, record.args ?? {}),
              isError: false,
            };
            // Ensure toolCall block is referenced on the active assistant message if not already
            const messages = [...s.messages];
            const targetIdx = activeStreamingMsgId
              ? messages.findIndex((m) => m.id === activeStreamingMsgId)
              : messages.length - 1;
            if (targetIdx >= 0 && messages[targetIdx].role === "assistant") {
              const hasRef = messages[targetIdx].blocks.some(
                (b) => b.type === "toolCall" && b.toolCallId === record.toolCallId
              );
              if (!hasRef) {
                messages[targetIdx] = {
                  ...messages[targetIdx],
                  blocks: [
                    ...messages[targetIdx].blocks,
                    {
                      type: "toolCall",
                      toolCallId: record.toolCallId,
                      toolName: record.toolName,
                      toolArgs: record.args ?? {},
                    },
                  ],
                };
              }
            }
            return {
              messages,
              toolCalls: {
                ...s.toolCalls,
                [record.toolCallId]: nextTool,
              },
            };
          });
          break;
        }

        case "tool_execution_update": {
          const partialText = extractTextFromToolContent(record.partialResult?.content);
          set((s) => {
            const existing = s.toolCalls[record.toolCallId];
            return {
              toolCalls: {
                ...s.toolCalls,
                [record.toolCallId]: {
                  toolCallId: record.toolCallId,
                  toolName: record.toolName,
                  args: record.args ?? existing?.args ?? {},
                  status: "running",
                  outputText: partialText || existing?.outputText || "",
                  diffText:
                    extractDiffText(
                      record.toolName,
                      record.args ?? existing?.args ?? {},
                      record.partialResult?.details
                    ) ?? existing?.diffText,
                  isError: false,
                },
              },
            };
          });
          break;
        }

        case "tool_execution_end": {
          const finalText = extractTextFromToolContent(record.result?.content);
          set((s) => {
            const existing = s.toolCalls[record.toolCallId];
            const args = existing?.args ?? {};
            return {
              toolCalls: {
                ...s.toolCalls,
                [record.toolCallId]: {
                  toolCallId: record.toolCallId,
                  toolName: record.toolName,
                  args,
                  status: record.isError ? "error" : "success",
                  outputText: finalText || existing?.outputText || "",
                  diffText:
                    extractDiffText(record.toolName, args, record.result?.details) ??
                    existing?.diffText,
                  exitCode:
                    record.toolName === "bash"
                      ? extractExitCode(record.result, finalText, record.isError)
                      : undefined,
                  durationMs: record.durationMs,
                  isError: record.isError,
                },
              },
            };
          });
          break;
        }

        case "session_info_changed": {
          set({ sessionName: record.name ?? null });
          break;
        }

        case "thinking_level_changed": {
          set({ thinkingLevel: record.level });
          break;
        }

        case "extension_error": {
          set({ rpcError: `Extension error (${record.event}): ${record.error}` });
          break;
        }

        default:
          break;
      }
    };

    const unEvent = transport.onEvent(handleWireRecord);
    const unStderr = transport.onStderr((line) => {
      const entry: StderrLogEntry = {
        id: logSeq++,
        timestamp: new Date().toLocaleTimeString("en-GB", { hour12: false }),
        line,
      };
      set((s) => ({
        stderrLogs: [...s.stderrLogs.slice(-299), entry],
      }));
    });
    transportCleanupFns.push(unEvent, unStderr);

    if (transport.onExit) {
      const unExit = transport.onExit((payload) => {
        activeStreamingMsgId = null;
        set({
          processExitInfo: payload,
          isStreaming: false,
          connectionStatus: "exited",
        });
      });
      transportCleanupFns.push(unExit);
    }

    if (transport.onParseError) {
      const unParse = transport.onParseError((payload) => {
        const entry: StderrLogEntry = {
          id: logSeq++,
          timestamp: new Date().toLocaleTimeString("en-GB", { hour12: false }),
          line: `[JSONL PARSE ERROR] ${payload.error} | raw=${payload.raw}`,
        };
        set((s) => ({
          stderrLogs: [...s.stderrLogs.slice(-299), entry],
        }));
      });
      transportCleanupFns.push(unParse);
    }

    try {
      await transport.connect(cwd, {
        selectedSkills: get().selectedSkillPaths,
      });
      set({ connectionStatus: "connected" });

      // Hydrate state, available models, messages, tree, and token telemetry
      await Promise.all([
        transport.send({ id: nextReqId("state"), type: "get_state" }),
        transport.send({ id: nextReqId("models"), type: "get_available_models" }),
        transport.send({ id: nextReqId("msgs"), type: "get_messages" }),
        transport.send({ id: nextReqId("tree"), type: "get_tree" }),
        transport.send({ id: nextReqId("stats"), type: "get_session_stats" }),
      ]);
    } catch (err) {
      const errObj = err as { code?: string; message?: string };
      if (errObj?.code === "PI_NOT_FOUND") {
        set({
          piNotFound: true,
          connectionStatus: "not_found",
          rpcError: null,
        });
      } else {
        set({
          connectionStatus: "error",
          rpcError: errObj?.message ?? String(err),
        });
      }
    }
  },

  switchMode: async (mode: TransportMode) => {
    if (mode === "tauri" && !get().tauriAvailable) {
      set({
        rpcError: "Tauri native backend is only available inside the macOS Luther desktop app.",
      });
      return;
    }
    if (mode === "tauri") {
      try {
        const status = await invoke<PiStatusPayload>("get_pi_status");
        if (status.status === "not_found") {
          set({
            transportMode: "tauri",
            piNotFound: true,
            connectionStatus: "not_found",
          });
          return;
        }
      } catch {
        // Proceed to connect which will report exact error
      }
    }
    await get().connect(get().cwd, mode);
  },

  switchCwd: async (newCwd: string) => {
    const trimmed = newCwd.trim();
    if (!trimmed) return;
    const updated = [trimmed, ...get().recentCwds.filter((d) => d !== trimmed)].slice(0, 5);
    await saveRecentCwds(updated);
    set({ cwd: trimmed, recentCwds: updated });
    await get().connect(trimmed, get().transportMode);
  },

  sendPrompt: async (text: string, attachedPaths: string[]) => {
    const trimmed = text.trim();
    if (!trimmed && attachedPaths.length === 0) return;
    if (!activeTransport) return;

    const images: ImageContent[] = [];
    const filePaths: string[] = [];

    for (const filePath of attachedPaths) {
      if (isImageFilePath(filePath) && isTauriRuntime() && get().transportMode === "tauri") {
        try {
          const encoded = await invoke<ImageContent>("read_file_as_image", { path: filePath });
          images.push(encoded);
          continue;
        } catch {
          // Fall back to path reference if reading fails
        }
      }
      filePaths.push(filePath);
    }

    let finalMessage = trimmed;
    if (filePaths.length > 0) {
      const refBlock = filePaths.map((p) => `- ${p}`).join("\n");
      finalMessage = finalMessage
        ? `${finalMessage}\n\nAttached files:\n${refBlock}`
        : `Please inspect these attached files:\n${refBlock}`;
    }

    const cmd: RpcCommand = {
      id: nextReqId("prompt"),
      type: "prompt",
      message: finalMessage,
      ...(images.length > 0 ? { images } : {}),
    };

    try {
      await activeTransport.send(cmd);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ rpcError: msg });
    }
  },

  abort: async () => {
    if (!activeTransport) return;
    try {
      await activeTransport.send({ id: nextReqId("abort"), type: "abort" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ rpcError: msg });
    }
  },

  newSession: async () => {
    if (!activeTransport) return;
    try {
      await activeTransport.send({ id: nextReqId("new"), type: "new_session" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ rpcError: msg });
    }
  },

  selectModel: async (provider: string, modelId: string) => {
    if (!activeTransport) return;
    try {
      await activeTransport.send({
        id: nextReqId("model"),
        type: "set_model",
        provider,
        modelId,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ rpcError: msg });
    }
  },

  restartPi: async () => {
    set({ processExitInfo: null });
    await get().connect(get().cwd, get().transportMode);
  },

  setCustomPiPath: async (path: string | null) => {
    if (!isTauriRuntime()) return;
    try {
      const info = await invoke<PiPathInfo>("set_custom_pi_path", { path });
      set({ piPathInfo: info });
      if (info.path) {
        set({ piNotFound: false });
        await get().connect(get().cwd, "tauri");
      } else {
        set({ piNotFound: true, connectionStatus: "not_found" });
      }
    } catch (err) {
      set({ rpcError: String(err) });
    }
  },

  refreshSkills: async () => {
    const dir = get().skillsDir || DEFAULT_SKILLS_DIR;
    if (isTauriRuntime()) {
      try {
        const res = await invoke<SkillsListPayload>("list_skills", { skillsDir: dir });
        set({
          skillsDir: res.skillsDir,
          resolvedSkillsDir: res.resolvedDir,
          availableSkills: res.skills,
        });
        return;
      } catch {
        // Fall through to empty list on error
      }
    }
    set({
      skillsDir: dir,
      resolvedSkillsDir: dir,
      availableSkills: MOCK_SKILLS,
    });
  },

  setSkillsDir: async (dir: string) => {
    const normalized = dir.trim() || DEFAULT_SKILLS_DIR;
    await saveSkillsDir(normalized);
    set({ skillsDir: normalized });
    await get().refreshSkills();
  },

  applySelectedSkills: async (paths: string[] | null) => {
    const normalized =
      paths === null ? null : Array.from(new Set(paths.map((p) => p.trim()).filter(Boolean)));
    await saveSelectedSkills(normalized);
    set({ selectedSkillPaths: normalized });
    if (!get().piNotFound) {
      await get().connect(get().cwd, get().transportMode);
    }
  },

  useMockModeFromEmptyState: async () => {
    set({ piNotFound: false });
    await get().connect(get().cwd, "mock");
  },

  clearRpcError: () => set({ rpcError: null }),
  toggleSidebar: () => useLayoutStore.getState().togglePrimarySidebar(),
  toggleLogs: () => useLayoutStore.getState().toggleBottomPanelTab("log"),
  setSettingsOpen: (open: boolean) => set({ settingsOpen: open }),
}));

useLayoutStore.subscribe((layout) => {
  const nextSidebarOpen = layout.primarySidebarOpen;
  const nextLogsOpen = layout.bottomPanelOpen && layout.bottomPanelTab === "log";
  const cur = usePiStore.getState();
  if (cur.sidebarOpen !== nextSidebarOpen || cur.logsOpen !== nextLogsOpen) {
    usePiStore.setState({
      sidebarOpen: nextSidebarOpen,
      logsOpen: nextLogsOpen,
    });
  }
});
