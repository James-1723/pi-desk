import { create } from "zustand";
import {
  clearTerminalInstance,
  disposeAllTerminalInstances,
  disposeTerminalInstance,
  spawnTerminalInstance,
  subscribeTerminalExit,
} from "../terminal/terminalRegistry";
import { usePiStore } from "./usePiStore";

export interface TerminalTab {
  id: string;
  index: number;
  title: string;
  cwd: string;
  pid: number | null;
  mode: "pty" | "mock";
  status: "running" | "exited";
  exitCode: number | null;
  exitSignal: string | null;
}

interface TerminalStoreState {
  tabs: TerminalTab[];
  activeTabId: string | null;
  spawning: boolean;
  error: string | null;
  focusRequestSeq: number;

  createTab: (cwdOverride?: string) => Promise<TerminalTab | null>;
  ensureInitialTab: () => Promise<void>;
  selectTab: (id: string) => void;
  closeTab: (id: string) => Promise<void>;
  restartTab: (id: string) => Promise<void>;
  clearActiveTerminal: () => void;
  requestFocus: () => void;
  clearError: () => void;
  disposeAll: () => Promise<void>;
}

let tabCounter = 1;
let initialSpawnPromise: Promise<void> | null = null;

function formatError(err: unknown): string {
  if (typeof err === "string") return err;
  if (err && typeof err === "object" && "message" in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim()) return msg;
  }
  if (err instanceof Error) return err.message;
  return "Failed to start terminal session";
}

export const useTerminalStore = create<TerminalStoreState>((set, get) => {
  // Reflect natural process exits (e.g., user ran `exit` or Ctrl+D) in tab metadata
  subscribeTerminalExit((ev) => {
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === ev.id
          ? {
              ...tab,
              status: "exited",
              exitCode: ev.code,
              exitSignal: ev.signal,
            }
          : tab
      ),
    }));
  });

  return {
    tabs: [],
    activeTabId: null,
    spawning: false,
    error: null,
    focusRequestSeq: 0,

    createTab: async (cwdOverride) => {
      const targetCwd = cwdOverride || usePiStore.getState().cwd || "/";
      set({ spawning: true, error: null });
      try {
        const spawned = await spawnTerminalInstance(targetCwd);
        const tab: TerminalTab = {
          id: spawned.id,
          index: tabCounter++,
          title: spawned.shell || "shell",
          cwd: spawned.cwd,
          pid: spawned.pid,
          mode: spawned.mode,
          status: "running",
          exitCode: null,
          exitSignal: null,
        };
        set((state) => ({
          tabs: [...state.tabs, tab],
          activeTabId: tab.id,
          spawning: false,
          focusRequestSeq: state.focusRequestSeq + 1,
        }));
        return tab;
      } catch (err) {
        set({ spawning: false, error: formatError(err) });
        return null;
      }
    },

    ensureInitialTab: async () => {
      if (get().tabs.length > 0) return;
      if (initialSpawnPromise) return initialSpawnPromise;
      initialSpawnPromise = (async () => {
        try {
          if (get().tabs.length === 0) {
            await get().createTab();
          }
        } finally {
          initialSpawnPromise = null;
        }
      })();
      return initialSpawnPromise;
    },

    selectTab: (id) => {
      const exists = get().tabs.some((t) => t.id === id);
      if (!exists) return;
      set((state) => ({
        activeTabId: id,
        focusRequestSeq: state.focusRequestSeq + 1,
      }));
    },

    closeTab: async (id) => {
      const prevTabs = get().tabs;
      const idx = prevTabs.findIndex((t) => t.id === id);
      if (idx === -1) return;

      const remaining = prevTabs.filter((t) => t.id !== id);
      let nextActive = get().activeTabId;
      if (nextActive === id) {
        if (remaining.length === 0) {
          nextActive = null;
        } else {
          const fallbackIdx = Math.min(idx, remaining.length - 1);
          nextActive = remaining[fallbackIdx].id;
        }
      }

      set((state) => ({
        tabs: remaining,
        activeTabId: nextActive,
        focusRequestSeq: nextActive ? state.focusRequestSeq + 1 : state.focusRequestSeq,
      }));

      await disposeTerminalInstance(id);
    },

    restartTab: async (id) => {
      const target = get().tabs.find((t) => t.id === id);
      if (!target) return;

      const targetCwd = target.cwd || usePiStore.getState().cwd || "/";
      const preservedIndex = target.index;
      set({ spawning: true, error: null });

      await disposeTerminalInstance(id);

      try {
        const spawned = await spawnTerminalInstance(targetCwd);
        const replacement: TerminalTab = {
          id: spawned.id,
          index: preservedIndex,
          title: spawned.shell || "shell",
          cwd: spawned.cwd,
          pid: spawned.pid,
          mode: spawned.mode,
          status: "running",
          exitCode: null,
          exitSignal: null,
        };
        set((state) => ({
          tabs: state.tabs.map((t) => (t.id === id ? replacement : t)),
          activeTabId: state.activeTabId === id ? replacement.id : state.activeTabId,
          spawning: false,
          focusRequestSeq: state.focusRequestSeq + 1,
        }));
      } catch (err) {
        set({ spawning: false, error: formatError(err) });
      }
    },

    clearActiveTerminal: () => {
      const activeId = get().activeTabId;
      if (activeId) {
        clearTerminalInstance(activeId);
      }
    },

    requestFocus: () => {
      set((state) => ({ focusRequestSeq: state.focusRequestSeq + 1 }));
    },

    clearError: () => set({ error: null }),

    disposeAll: async () => {
      set({ tabs: [], activeTabId: null, spawning: false, error: null });
      await disposeAllTerminalInstances();
    },
  };
});
