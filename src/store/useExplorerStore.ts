import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { create } from "zustand";
import {
  buildMockWorkspaceTree,
  getMockGitStatus,
  readMockWorkspaceFile,
  type FileTreeNode,
  type GitFileStatus,
  type ReadFilePayload,
} from "../explorer/mockWorkspace";
import { isTauriRuntime } from "../pi/transport";

export interface PreviewFileTab {
  path: string;
  relativePath: string;
  name: string;
  content: string;
  language: string;
  sizeBytes: number;
  lineCount: number;
  isBinary: boolean;
  truncated: boolean;
  loading: boolean;
  error: string | null;
}

interface ExplorerStoreState {
  cwd: string;
  nodes: FileTreeNode[];
  gitStatus: Record<string, GitFileStatus>;
  expandedPaths: Record<string, boolean>;
  selectedPath: string | null;
  filterQuery: string;
  showHidden: boolean;
  loading: boolean;
  error: string | null;

  openTabs: PreviewFileTab[];
  activeCenterTab: string; // "chat" or file absolute path

  pendingAttachPaths: string[];
  feedbackMessage: string | null;

  syncWorkspace: (cwd: string) => Promise<void>;
  refresh: () => Promise<void>;
  toggleShowHidden: () => Promise<void>;
  setFilterQuery: (query: string) => void;
  setSelectedPath: (path: string | null) => void;
  toggleExpanded: (path: string) => void;
  setExpanded: (path: string, expanded: boolean) => void;
  collapseAll: () => void;

  openFile: (node: Pick<FileTreeNode, "path" | "relativePath" | "name">) => Promise<void>;
  refreshOpenTab: (path: string) => Promise<void>;
  closeTab: (path: string) => void;
  closeAllTabs: () => void;
  setActiveCenterTab: (tabId: string) => void;

  attachToPrompt: (path: string) => void;
  consumePendingAttachPaths: () => string[];
  revealInFinder: (path: string) => Promise<void>;
  showFeedback: (message: string) => void;
}

const VALID_GIT_STATUSES = new Set<GitFileStatus>(["M", "A", "D", "R", "U", "C"]);

function normalizeGitMap(raw: Record<string, string>): Record<string, GitFileStatus> {
  const result: Record<string, GitFileStatus> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (VALID_GIT_STATUSES.has(val as GitFileStatus)) {
      result[key] = val as GitFileStatus;
    }
  }
  return result;
}

function getDefaultExpandedPaths(nodes: FileTreeNode[]): Record<string, boolean> {
  const expanded: Record<string, boolean> = {};
  for (const node of nodes) {
    if (node.isDir && (node.name === "src" || node.name === "src-tauri")) {
      expanded[node.path] = true;
    }
  }
  return expanded;
}

let fsEventUnlisten: UnlistenFn | null = null;
let fsRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let feedbackTimer: ReturnType<typeof setTimeout> | null = null;
let watchedCwd: string | null = null;

async function ensureFsListener(): Promise<void> {
  if (!isTauriRuntime() || fsEventUnlisten) return;
  try {
    fsEventUnlisten = await listen<{ cwd: string }>("workspace-fs-changed", () => {
      if (fsRefreshTimer) clearTimeout(fsRefreshTimer);
      fsRefreshTimer = setTimeout(() => {
        fsRefreshTimer = null;
        const st = useExplorerStore.getState();
        void st.refresh();
        // Refresh currently active preview tab if a file is open
        if (st.activeCenterTab !== "chat") {
          void st.refreshOpenTab(st.activeCenterTab);
        }
      }, 150);
    });
  } catch {
    // Ignore listener setup failure outside Tauri
  }
}

export const useExplorerStore = create<ExplorerStoreState>((set, get) => ({
  cwd: "",
  nodes: [],
  gitStatus: {},
  expandedPaths: {},
  selectedPath: null,
  filterQuery: "",
  showHidden: false,
  loading: false,
  error: null,

  openTabs: [],
  activeCenterTab: "chat",

  pendingAttachPaths: [],
  feedbackMessage: null,

  syncWorkspace: async (cwd: string) => {
    const trimmed = cwd.trim();
    if (!trimmed) return;
    const cwdChanged = get().cwd !== trimmed;

    if (cwdChanged) {
      set({
        cwd: trimmed,
        selectedPath: null,
        openTabs: [],
        activeCenterTab: "chat",
        error: null,
      });
    }

    await get().refresh();

    if (cwdChanged) {
      set({ expandedPaths: getDefaultExpandedPaths(get().nodes) });
    }

    if (isTauriRuntime() && watchedCwd !== trimmed) {
      watchedCwd = trimmed;
      await ensureFsListener();
      try {
        await invoke("watch_workspace", { cwd: trimmed });
      } catch {
        // Non-fatal: manual refresh still works
      }
    }
  },

  refresh: async () => {
    const { cwd, showHidden } = get();
    if (!cwd) return;
    set({ loading: true, error: null });

    if (isTauriRuntime()) {
      try {
        const [nodes, rawGit] = await Promise.all([
          invoke<FileTreeNode[]>("list_workspace_tree", { cwd, showHidden }),
          invoke<Record<string, string>>("get_git_status", { cwd }).catch(
            () => ({}) as Record<string, string>
          ),
        ]);
        set({
          nodes,
          gitStatus: normalizeGitMap(rawGit),
          loading: false,
          error: null,
        });
        return;
      } catch (err) {
        const msg =
          typeof err === "object" && err && "message" in err
            ? String((err as { message: unknown }).message)
            : String(err);
        set({ loading: false, error: msg });
        return;
      }
    }

    // Browser Mock mode
    const nodes = buildMockWorkspaceTree(cwd, showHidden);
    const gitStatus = getMockGitStatus();
    set({
      nodes,
      gitStatus,
      loading: false,
      error: null,
    });
  },

  toggleShowHidden: async () => {
    set((s) => ({ showHidden: !s.showHidden }));
    await get().refresh();
  },

  setFilterQuery: (query) => set({ filterQuery: query }),
  setSelectedPath: (path) => set({ selectedPath: path }),

  toggleExpanded: (path) =>
    set((s) => ({
      expandedPaths: {
        ...s.expandedPaths,
        [path]: !s.expandedPaths[path],
      },
    })),

  setExpanded: (path, expanded) =>
    set((s) => ({
      expandedPaths: {
        ...s.expandedPaths,
        [path]: expanded,
      },
    })),

  collapseAll: () => set({ expandedPaths: {} }),

  openFile: async (node) => {
    const existing = get().openTabs.find((t) => t.path === node.path);
    set({
      selectedPath: node.path,
      activeCenterTab: node.path,
    });

    if (existing && !existing.error) {
      return;
    }

    if (!existing) {
      const placeholder: PreviewFileTab = {
        path: node.path,
        relativePath: node.relativePath,
        name: node.name,
        content: "",
        language: "text",
        sizeBytes: 0,
        lineCount: 0,
        isBinary: false,
        truncated: false,
        loading: true,
        error: null,
      };
      set((s) => ({
        openTabs: [...s.openTabs, placeholder],
      }));
    }

    await get().refreshOpenTab(node.path);
  },

  refreshOpenTab: async (path: string) => {
    const { cwd } = get();
    if (!cwd) return;

    const patchTab = (patch: Partial<PreviewFileTab>) => {
      set((s) => ({
        openTabs: s.openTabs.map((t) => (t.path === path ? { ...t, ...patch } : t)),
      }));
    };

    try {
      const payload: ReadFilePayload = isTauriRuntime()
        ? await invoke<ReadFilePayload>("read_workspace_file", { cwd, path })
        : readMockWorkspaceFile(cwd, path);

      patchTab({
        relativePath: payload.relativePath,
        content: payload.content,
        language: payload.language,
        sizeBytes: payload.sizeBytes,
        lineCount: payload.lineCount,
        isBinary: payload.isBinary,
        truncated: payload.truncated,
        loading: false,
        error: null,
      });
    } catch (err) {
      const msg =
        typeof err === "object" && err && "message" in err
          ? String((err as { message: unknown }).message)
          : String(err);
      patchTab({ loading: false, error: msg });
    }
  },

  closeTab: (path) => {
    set((s) => {
      const idx = s.openTabs.findIndex((t) => t.path === path);
      if (idx === -1) return s;
      const nextTabs = s.openTabs.filter((t) => t.path !== path);
      let nextActive = s.activeCenterTab;
      if (s.activeCenterTab === path) {
        if (nextTabs.length === 0) {
          nextActive = "chat";
        } else {
          const fallbackIdx = Math.min(idx, nextTabs.length - 1);
          nextActive = nextTabs[fallbackIdx].path;
        }
      }
      return {
        openTabs: nextTabs,
        activeCenterTab: nextActive,
        selectedPath:
          s.selectedPath === path ? (nextActive === "chat" ? null : nextActive) : s.selectedPath,
      };
    });
  },

  closeAllTabs: () => set({ openTabs: [], activeCenterTab: "chat", selectedPath: null }),
  setActiveCenterTab: (tabId) =>
    set((s) => ({
      activeCenterTab: tabId,
      selectedPath: tabId === "chat" ? s.selectedPath : tabId,
    })),

  attachToPrompt: (path) => {
    set((s) => ({
      pendingAttachPaths: s.pendingAttachPaths.includes(path)
        ? s.pendingAttachPaths
        : [...s.pendingAttachPaths, path],
      activeCenterTab: "chat",
    }));
    get().showFeedback("Attached to prompt");
  },

  consumePendingAttachPaths: () => {
    const pending = get().pendingAttachPaths;
    if (pending.length > 0) {
      set({ pendingAttachPaths: [] });
    }
    return pending;
  },

  revealInFinder: async (path) => {
    if (isTauriRuntime()) {
      try {
        await invoke("reveal_in_finder", { path });
        get().showFeedback("Revealed in Finder");
      } catch (err) {
        const msg =
          typeof err === "object" && err && "message" in err
            ? String((err as { message: unknown }).message)
            : String(err);
        get().showFeedback(`Reveal failed: ${msg}`);
      }
      return;
    }

    try {
      await navigator.clipboard?.writeText(path);
    } catch {
      // ignore clipboard errors in restricted environments
    }
    get().showFeedback("Finder requires desktop app — path copied");
  },

  showFeedback: (message) => {
    if (feedbackTimer) clearTimeout(feedbackTimer);
    set({ feedbackMessage: message });
    feedbackTimer = setTimeout(() => {
      feedbackTimer = null;
      set({ feedbackMessage: null });
    }, 2000);
  },
}));
