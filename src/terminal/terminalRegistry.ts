import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { isTauriRuntime } from "../pi/transport";
import { getTheme, type ThemeId } from "../styles/theme";
import { spawnMockPty, type MockPtyHandle } from "./mockPty";
import { buildXtermTheme, resolveTerminalFontFamily } from "./xtermTheme";

export interface TerminalSpawnPayload {
  id: string;
  shell: string;
  cwd: string;
  pid: number | null;
}

export interface TerminalOutputEvent {
  id: string;
  dataB64: string;
}

export interface TerminalExitEvent {
  id: string;
  code: number | null;
  signal: string | null;
}

export interface TerminalInstanceRecord {
  id: string;
  mode: "pty" | "mock";
  term: Terminal;
  fitAddon: FitAddon;
  hostEl: HTMLDivElement;
  opened: boolean;
  lastCols: number;
  lastRows: number;
  mockPty: MockPtyHandle | null;
  disposables: Array<() => void>;
}

const instances = new Map<string, TerminalInstanceRecord>();
const pendingOutput = new Map<string, Uint8Array[]>();
const pendingExit = new Map<string, TerminalExitEvent>();
const exitListeners = new Set<(event: TerminalExitEvent) => void>();

let tauriEventsInitialized: Promise<void> | null = null;
let tauriUnlistens: UnlistenFn[] = [];

function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return true;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const binary = window.atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function notifyExit(event: TerminalExitEvent): void {
  const rec = instances.get(event.id);
  if (rec) {
    const exitDetail =
      event.signal !== null
        ? `signal ${event.signal}`
        : `exit code ${event.code ?? 0}`;
    rec.term.write(`\r\n\x1b[90m[Process exited (${exitDetail})]\x1b[0m\r\n`);
  }
  for (const listener of exitListeners) {
    listener(event);
  }
}

export function subscribeTerminalExit(listener: (event: TerminalExitEvent) => void): () => void {
  exitListeners.add(listener);
  return () => {
    exitListeners.delete(listener);
  };
}

export async function ensureTauriTerminalListeners(): Promise<void> {
  if (!isTauriRuntime()) return;
  if (tauriEventsInitialized) return tauriEventsInitialized;

  tauriEventsInitialized = (async () => {
    const unlistenOut = await listen<TerminalOutputEvent>("terminal_output", (ev) => {
      const { id, dataB64 } = ev.payload;
      if (!dataB64) return;
      const bytes = decodeBase64ToBytes(dataB64);
      const rec = instances.get(id);
      if (rec) {
        rec.term.write(bytes);
      } else {
        const queued = pendingOutput.get(id) ?? [];
        queued.push(bytes);
        pendingOutput.set(id, queued);
      }
    });

    const unlistenExit = await listen<TerminalExitEvent>("terminal_exit", (ev) => {
      const payload = ev.payload;
      if (instances.has(payload.id)) {
        notifyExit(payload);
      } else {
        pendingExit.set(payload.id, payload);
      }
    });

    tauriUnlistens = [unlistenOut, unlistenExit];
  })().catch((err) => {
    tauriEventsInitialized = null;
    throw err;
  });

  return tauriEventsInitialized;
}

function createXtermInstance(
  id: string,
  mode: "pty" | "mock",
  onInput: (data: string) => void
): TerminalInstanceRecord {
  const theme = getTheme();
  const term = new Terminal({
    fontFamily: resolveTerminalFontFamily(),
    fontSize: 13,
    lineHeight: 1.35,
    cursorBlink: true,
    cursorStyle: "block",
    scrollback: 5000,
    convertEol: false,
    allowProposedApi: false,
    theme: buildXtermTheme(theme),
  });

  const fitAddon = new FitAddon();
  term.loadAddon(fitAddon);

  const hostEl = document.createElement("div");
  hostEl.className = "luther-xterm-host";
  hostEl.style.width = "100%";
  hostEl.style.height = "100%";

  // Allow Luther global shortcuts (Ctrl+`, ⌘B, ⌘J, ⌘L, ⌘N, ⌘O, ⌘,, ⌘., ⌘⇧E, ⌘⌥B)
  // to bubble cleanly to window / native menu while keeping standard Ctrl+C/D/Z/L inside PTY.
  term.attachCustomKeyEventHandler((event) => {
    if (event.type !== "keydown") return true;

    // Ctrl+` always toggles/focuses Terminal
    if (
      event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.shiftKey &&
      (event.key === "`" || event.code === "Backquote")
    ) {
      return false;
    }

    if (isMacPlatform() && event.metaKey && !event.ctrlKey) {
      const lower = event.key.toLowerCase();
      // ⌘K clears scrollback buffer like native macOS Terminal
      if (!event.shiftKey && !event.altKey && lower === "k") {
        event.preventDefault();
        term.clear();
        return false;
      }
      // ⌘C copies active selection if present
      if (!event.shiftKey && !event.altKey && lower === "c" && term.hasSelection()) {
        const selected = term.getSelection();
        if (selected && navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(selected).catch(() => {});
        }
        return false;
      }
      // Let global Luther shortcuts pass through to window/native menu
      if (
        lower === "b" ||
        lower === "j" ||
        lower === "l" ||
        lower === "n" ||
        lower === "o" ||
        lower === "," ||
        event.key === "." ||
        (event.shiftKey && lower === "e") ||
        (event.altKey && (lower === "b" || event.code === "KeyB"))
      ) {
        return false;
      }
    }

    return true;
  });

  const dataDisposable = term.onData((data) => {
    onInput(data);
  });

  const rec: TerminalInstanceRecord = {
    id,
    mode,
    term,
    fitAddon,
    hostEl,
    opened: false,
    lastCols: term.cols,
    lastRows: term.rows,
    mockPty: null,
    disposables: [() => dataDisposable.dispose()],
  };

  instances.set(id, rec);

  // Replay any early PTY chunks received before terminal_spawn returned
  const queued = pendingOutput.get(id);
  if (queued) {
    for (const chunk of queued) {
      term.write(chunk);
    }
    pendingOutput.delete(id);
  }

  const earlyExit = pendingExit.get(id);
  if (earlyExit) {
    pendingExit.delete(id);
    queueMicrotask(() => notifyExit(earlyExit));
  }

  return rec;
}

export async function spawnTerminalInstance(
  cwd: string,
  cols = 80,
  rows = 24
): Promise<{
  id: string;
  shell: string;
  cwd: string;
  pid: number | null;
  mode: "pty" | "mock";
}> {
  if (isTauriRuntime()) {
    await ensureTauriTerminalListeners();
    const payload = await invoke<TerminalSpawnPayload>("terminal_spawn", {
      cwd,
      cols,
      rows,
    });
    createXtermInstance(payload.id, "pty", (data) => {
      void invoke("terminal_write", { id: payload.id, data }).catch(() => {
        // Ignore writes after process exit
      });
    });
    return {
      id: payload.id,
      shell: payload.shell,
      cwd: payload.cwd,
      pid: payload.pid,
      mode: "pty",
    };
  }

  // Browser preview mode: interactive mock PTY
  let handle: MockPtyHandle | null = null;
  let termId = "";

  handle = spawnMockPty(
    cwd,
    (chunk) => {
      const rec = instances.get(termId);
      if (rec) {
        rec.term.write(chunk);
      }
    },
    (code) => {
      notifyExit({ id: termId, code, signal: null });
    }
  );
  termId = handle.id;

  const rec = createXtermInstance(handle.id, "mock", (data) => {
    handle?.write(data);
  });
  rec.mockPty = handle;

  return {
    id: handle.id,
    shell: handle.shell,
    cwd: handle.cwd,
    pid: null,
    mode: "mock",
  };
}

export function attachTerminalToContainer(id: string, container: HTMLElement): boolean {
  const rec = instances.get(id);
  if (!rec) return false;

  if (rec.hostEl.parentElement !== container) {
    container.innerHTML = "";
    container.appendChild(rec.hostEl);
  }

  if (!rec.opened) {
    rec.term.open(rec.hostEl);
    rec.opened = true;
  }

  // Refresh theme on attach in case theme changed while unmounted/hidden
  const theme = getTheme();
  rec.term.options.theme = buildXtermTheme(theme);
  rec.term.options.fontFamily = resolveTerminalFontFamily();
  return true;
}

export function detachTerminalFromContainer(id: string): void {
  const rec = instances.get(id);
  if (!rec) return;
  if (rec.hostEl.parentElement) {
    rec.hostEl.parentElement.removeChild(rec.hostEl);
  }
}

export function fitTerminalInstance(id: string): { cols: number; rows: number } | null {
  const rec = instances.get(id);
  if (!rec || !rec.opened) return null;
  if (!rec.hostEl.isConnected) return null;

  const rect = rec.hostEl.getBoundingClientRect();
  if (rect.width < 20 || rect.height < 20) return null;

  try {
    rec.fitAddon.fit();
  } catch {
    return null;
  }

  const cols = rec.term.cols;
  const rows = rec.term.rows;
  if (cols > 0 && rows > 0 && (cols !== rec.lastCols || rows !== rec.lastRows)) {
    rec.lastCols = cols;
    rec.lastRows = rows;
    if (rec.mode === "pty" && isTauriRuntime()) {
      void invoke("terminal_resize", { id, cols, rows }).catch(() => {
        // Ignore resize error on exited PTY
      });
    } else if (rec.mockPty) {
      rec.mockPty.resize(cols, rows);
    }
  }

  return { cols, rows };
}

export function focusTerminalInstance(id: string): void {
  const rec = instances.get(id);
  if (!rec || !rec.opened || !rec.hostEl.isConnected) return;
  rec.term.focus();
}

export function clearTerminalInstance(id: string): void {
  const rec = instances.get(id);
  if (!rec) return;
  rec.term.clear();
}

export function applyThemeToAllTerminals(theme: ThemeId): void {
  const xtermTheme = buildXtermTheme(theme);
  const fontFamily = resolveTerminalFontFamily();
  for (const rec of instances.values()) {
    rec.term.options.theme = xtermTheme;
    rec.term.options.fontFamily = fontFamily;
  }
}

export async function disposeTerminalInstance(id: string): Promise<void> {
  const rec = instances.get(id);
  pendingOutput.delete(id);
  pendingExit.delete(id);

  if (rec) {
    instances.delete(id);
    for (const dispose of rec.disposables) {
      dispose();
    }
    rec.mockPty?.kill();
    if (rec.hostEl.parentElement) {
      rec.hostEl.parentElement.removeChild(rec.hostEl);
    }
    rec.term.dispose();
  }

  if (isTauriRuntime()) {
    try {
      await invoke("terminal_kill", { id });
    } catch {
      // Process may already have exited
    }
  }
}

export async function disposeAllTerminalInstances(): Promise<void> {
  const ids = Array.from(instances.keys());
  for (const id of ids) {
    const rec = instances.get(id);
    if (!rec) continue;
    instances.delete(id);
    for (const dispose of rec.disposables) {
      dispose();
    }
    rec.mockPty?.kill();
    if (rec.hostEl.parentElement) {
      rec.hostEl.parentElement.removeChild(rec.hostEl);
    }
    rec.term.dispose();
  }
  pendingOutput.clear();
  pendingExit.clear();

  if (isTauriRuntime()) {
    try {
      await invoke("terminal_kill_all");
    } catch {
      // Ignore cleanup errors
    }
  }

  for (const unlisten of tauriUnlistens) {
    unlisten();
  }
  tauriUnlistens = [];
  tauriEventsInitialized = null;
}
