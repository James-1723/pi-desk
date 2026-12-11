import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import type {
  SessionDetailPayload,
  SessionListPayload,
  SessionScope,
  SessionSummary,
} from "../pi/protocol";
import { isTauriRuntime } from "../pi/transport";
import { listMockSessions, readMockSession } from "../sessions/mockSessions";
import { useExplorerStore } from "./useExplorerStore";
import { usePiStore } from "./usePiStore";

interface SessionHistoryStoreState {
  cwd: string;
  scope: SessionScope;
  sessionsDir: string;
  sessions: SessionSummary[];
  searchQuery: string;
  loading: boolean;
  error: string | null;

  previewPath: string | null;
  previewSession: SessionDetailPayload | null;
  previewLeafId: string | null;
  previewLoading: boolean;
  previewError: string | null;

  resumingPath: string | null;
  feedbackMessage: string | null;

  syncWorkspace: (cwd: string) => Promise<void>;
  refresh: () => Promise<void>;
  setScope: (scope: SessionScope) => Promise<void>;
  setSearchQuery: (query: string) => void;
  openPreview: (filePath: string) => Promise<void>;
  selectPreviewLeaf: (entryId: string) => void;
  resetPreviewLeaf: () => void;
  clearPreview: () => void;
  resumeSession: (filePath: string) => Promise<void>;
  showFeedback: (message: string) => void;
}

let refreshSeq = 0;
let feedbackTimer: ReturnType<typeof setTimeout> | null = null;

function formatErrorMessage(err: unknown): string {
  if (typeof err === "object" && err && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return err instanceof Error ? err.message : String(err);
}

function isLiveSessionPath(filePath: string, sessions: SessionSummary[]): boolean {
  const pi = usePiStore.getState();
  if (pi.sessionFile && filePath === pi.sessionFile) {
    return true;
  }
  if (pi.sessionId) {
    const match = sessions.find((s) => s.filePath === filePath);
    if (match && match.id === pi.sessionId && match.cwd === pi.cwd) {
      return true;
    }
  }
  return false;
}

export const useSessionHistoryStore = create<SessionHistoryStoreState>((set, get) => ({
  cwd: "",
  scope: "cwd",
  sessionsDir: "",
  sessions: [],
  searchQuery: "",
  loading: false,
  error: null,

  previewPath: null,
  previewSession: null,
  previewLeafId: null,
  previewLoading: false,
  previewError: null,

  resumingPath: null,
  feedbackMessage: null,

  syncWorkspace: async (cwd: string) => {
    const trimmed = cwd.trim();
    if (!trimmed) return;
    const cwdChanged = get().cwd !== trimmed;
    if (cwdChanged) {
      set({
        cwd: trimmed,
        previewPath: null,
        previewSession: null,
        previewLeafId: null,
        previewLoading: false,
        previewError: null,
        error: null,
      });
    }
    await get().refresh();
  },

  refresh: async () => {
    const { cwd, scope } = get();
    if (!cwd) return;
    const reqId = ++refreshSeq;
    set({ loading: true, error: null });

    const useTauri = isTauriRuntime() && usePiStore.getState().transportMode === "tauri";

    if (useTauri) {
      try {
        const payload = await invoke<SessionListPayload>("list_pi_sessions", {
          cwd,
          scope,
        });
        if (reqId !== refreshSeq) return;
        set({
          sessionsDir: payload.sessionsDir,
          sessions: payload.sessions,
          loading: false,
          error: null,
        });
      } catch (err) {
        if (reqId !== refreshSeq) return;
        set({
          loading: false,
          error: formatErrorMessage(err),
        });
      }
      return;
    }

    try {
      const payload = listMockSessions(cwd, scope);
      if (reqId !== refreshSeq) return;
      set({
        sessionsDir: payload.sessionsDir,
        sessions: payload.sessions,
        loading: false,
        error: null,
      });
    } catch (err) {
      if (reqId !== refreshSeq) return;
      set({
        loading: false,
        error: formatErrorMessage(err),
      });
    }
  },

  setScope: async (scope: SessionScope) => {
    if (get().scope === scope) return;
    set({ scope });
    await get().refresh();
  },

  setSearchQuery: (query: string) => set({ searchQuery: query }),

  openPreview: async (filePath: string) => {
    const trimmed = filePath.trim();
    if (!trimmed) return;

    if (isLiveSessionPath(trimmed, get().sessions)) {
      get().clearPreview();
      useExplorerStore.getState().setActiveCenterTab("chat");
      return;
    }

    set({
      previewPath: trimmed,
      previewLoading: true,
      previewError: null,
    });
    useExplorerStore.getState().setActiveCenterTab("chat");

    const useTauri = isTauriRuntime() && usePiStore.getState().transportMode === "tauri";

    try {
      const detail = useTauri
        ? await invoke<SessionDetailPayload>("read_pi_session", { path: trimmed })
        : readMockSession(trimmed);

      if (get().previewPath !== trimmed) return;

      set({
        previewSession: detail,
        previewLeafId: detail.leafId,
        previewLoading: false,
        previewError: null,
      });
    } catch (err) {
      if (get().previewPath !== trimmed) return;
      set({
        previewSession: null,
        previewLeafId: null,
        previewLoading: false,
        previewError: formatErrorMessage(err),
      });
    }
  },

  selectPreviewLeaf: (entryId: string) => {
    if (!entryId) return;
    set({ previewLeafId: entryId });
  },

  resetPreviewLeaf: () => {
    set((s) => ({
      previewLeafId: s.previewSession?.leafId ?? null,
    }));
  },

  clearPreview: () => {
    set({
      previewPath: null,
      previewSession: null,
      previewLeafId: null,
      previewLoading: false,
      previewError: null,
    });
  },

  resumeSession: async (filePath: string) => {
    const trimmed = filePath.trim();
    if (!trimmed) return;
    const pi = usePiStore.getState();
    if (pi.isStreaming || get().resumingPath !== null) return;

    set({ resumingPath: trimmed });
    try {
      const ok = await pi.switchSession(trimmed);
      if (ok) {
        get().clearPreview();
        useExplorerStore.getState().setActiveCenterTab("chat");
        get().showFeedback("Session resumed");
        void get().refresh();
      }
    } finally {
      set({ resumingPath: null });
    }
  },

  showFeedback: (message: string) => {
    if (feedbackTimer) clearTimeout(feedbackTimer);
    set({ feedbackMessage: message });
    feedbackTimer = setTimeout(() => {
      feedbackTimer = null;
      set({ feedbackMessage: null });
    }, 2000);
  },
}));

// Keep historical preview & session list synchronized with live Pi state transitions
let prevPiSessionId: string | null = usePiStore.getState().sessionId;
let prevPiSessionFile: string | null = usePiStore.getState().sessionFile;
let prevPiStreaming = usePiStore.getState().isStreaming;
let prevTransportMode = usePiStore.getState().transportMode;

usePiStore.subscribe((pi) => {
  const history = useSessionHistoryStore.getState();
  const modeChanged = pi.transportMode !== prevTransportMode;
  const sessionChanged =
    (pi.sessionId !== null && pi.sessionId !== prevPiSessionId) ||
    (pi.sessionFile !== null && pi.sessionFile !== prevPiSessionFile);
  const streamingFinished = prevPiStreaming && !pi.isStreaming;

  prevPiSessionId = pi.sessionId;
  prevPiSessionFile = pi.sessionFile;
  prevPiStreaming = pi.isStreaming;
  prevTransportMode = pi.transportMode;

  if (modeChanged || sessionChanged) {
    // Clearing preview when a new/switched session activates ensures ⌘N / + NEW SESSION returns straight to Live Chat
    if (history.previewPath !== null || history.previewSession !== null || history.previewLoading) {
      history.clearPreview();
    }
    if (history.cwd) {
      void history.refresh();
    }
  } else if (streamingFinished && history.cwd) {
    void history.refresh();
  }
});
