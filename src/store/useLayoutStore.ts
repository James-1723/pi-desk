import { load as loadStore } from "@tauri-apps/plugin-store";
import { create } from "zustand";
import { isTauriRuntime } from "../pi/transport";

export type PrimarySidebarView = "sessions" | "explorer";
export type BottomPanelTab = "terminal" | "log";

export interface PersistedLayoutState {
  primarySidebarOpen: boolean;
  primarySidebarView: PrimarySidebarView;
  primarySidebarWidth: number;
  bottomPanelOpen: boolean;
  bottomPanelTab: BottomPanelTab;
  bottomPanelHeight: number;
  secondarySidebarOpen: boolean;
  secondarySidebarWidth: number;
}

export const LAYOUT_BOUNDS = {
  primarySidebar: { min: 200, max: 480, default: 280 },
  secondarySidebar: { min: 240, max: 520, default: 320 },
  bottomPanel: { min: 120, max: 520, default: 220 },
} as const;

const LAYOUT_STORAGE_KEY = "luther_layout_v1";
const SETTINGS_STORE_FILE = "luther-settings.json";

const DEFAULT_LAYOUT: PersistedLayoutState = {
  primarySidebarOpen: true,
  primarySidebarView: "sessions",
  primarySidebarWidth: LAYOUT_BOUNDS.primarySidebar.default,
  bottomPanelOpen: false,
  bottomPanelTab: "log",
  bottomPanelHeight: LAYOUT_BOUNDS.bottomPanel.default,
  secondarySidebarOpen: false,
  secondarySidebarWidth: LAYOUT_BOUNDS.secondarySidebar.default,
};

function clampPx(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.round(Math.min(max, Math.max(min, value)));
}

function isPrimarySidebarView(value: unknown): value is PrimarySidebarView {
  return value === "sessions" || value === "explorer";
}

function isBottomPanelTab(value: unknown): value is BottomPanelTab {
  return value === "terminal" || value === "log";
}

function sanitizeLayout(raw: unknown): PersistedLayoutState {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_LAYOUT };
  const obj = raw as Record<string, unknown>;
  return {
    primarySidebarOpen:
      typeof obj.primarySidebarOpen === "boolean"
        ? obj.primarySidebarOpen
        : DEFAULT_LAYOUT.primarySidebarOpen,
    primarySidebarView: isPrimarySidebarView(obj.primarySidebarView)
      ? obj.primarySidebarView
      : DEFAULT_LAYOUT.primarySidebarView,
    primarySidebarWidth: clampPx(
      obj.primarySidebarWidth,
      LAYOUT_BOUNDS.primarySidebar.min,
      LAYOUT_BOUNDS.primarySidebar.max,
      LAYOUT_BOUNDS.primarySidebar.default
    ),
    bottomPanelOpen:
      typeof obj.bottomPanelOpen === "boolean"
        ? obj.bottomPanelOpen
        : DEFAULT_LAYOUT.bottomPanelOpen,
    bottomPanelTab: isBottomPanelTab(obj.bottomPanelTab)
      ? obj.bottomPanelTab
      : DEFAULT_LAYOUT.bottomPanelTab,
    bottomPanelHeight: clampPx(
      obj.bottomPanelHeight,
      LAYOUT_BOUNDS.bottomPanel.min,
      LAYOUT_BOUNDS.bottomPanel.max,
      LAYOUT_BOUNDS.bottomPanel.default
    ),
    secondarySidebarOpen:
      typeof obj.secondarySidebarOpen === "boolean"
        ? obj.secondarySidebarOpen
        : DEFAULT_LAYOUT.secondarySidebarOpen,
    secondarySidebarWidth: clampPx(
      obj.secondarySidebarWidth,
      LAYOUT_BOUNDS.secondarySidebar.min,
      LAYOUT_BOUNDS.secondarySidebar.max,
      LAYOUT_BOUNDS.secondarySidebar.default
    ),
  };
}

function pickPersisted(state: PersistedLayoutState): PersistedLayoutState {
  return {
    primarySidebarOpen: state.primarySidebarOpen,
    primarySidebarView: state.primarySidebarView,
    primarySidebarWidth: state.primarySidebarWidth,
    bottomPanelOpen: state.bottomPanelOpen,
    bottomPanelTab: state.bottomPanelTab,
    bottomPanelHeight: state.bottomPanelHeight,
    secondarySidebarOpen: state.secondarySidebarOpen,
    secondarySidebarWidth: state.secondarySidebarWidth,
  };
}

function readInitialLayout(): PersistedLayoutState {
  if (typeof window === "undefined") return { ...DEFAULT_LAYOUT };
  try {
    const saved = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!saved) return { ...DEFAULT_LAYOUT };
    return sanitizeLayout(JSON.parse(saved));
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

let hasLocalMutation = false;
let tauriSaveTimer: ReturnType<typeof setTimeout> | null = null;

function persistLayout(next: PersistedLayoutState): void {
  hasLocalMutation = true;
  const payload = pickPersisted(next);

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  if (isTauriRuntime()) {
    if (tauriSaveTimer) clearTimeout(tauriSaveTimer);
    tauriSaveTimer = setTimeout(() => {
      tauriSaveTimer = null;
      void loadStore(SETTINGS_STORE_FILE)
        .then(async (store) => {
          await store.set(LAYOUT_STORAGE_KEY, payload);
          await store.save();
        })
        .catch(() => {
          // Ignore Tauri store write failure
        });
    }, 120);
  }
}

export interface LayoutStoreState extends PersistedLayoutState {
  setPrimarySidebarOpen: (open: boolean) => void;
  togglePrimarySidebar: () => void;
  setPrimarySidebarView: (view: PrimarySidebarView) => void;
  selectPrimarySidebarView: (view: PrimarySidebarView) => void;
  openExplorer: () => void;
  setPrimarySidebarWidth: (widthPx: number) => void;

  setBottomPanelOpen: (open: boolean) => void;
  toggleBottomPanel: () => void;
  setBottomPanelTab: (tab: BottomPanelTab) => void;
  toggleBottomPanelTab: (tab: BottomPanelTab) => void;
  setBottomPanelHeight: (heightPx: number) => void;

  setSecondarySidebarOpen: (open: boolean) => void;
  toggleSecondarySidebar: () => void;
  setSecondarySidebarWidth: (widthPx: number) => void;

  resetLayout: () => void;
}

const initialLayout = readInitialLayout();

export const useLayoutStore = create<LayoutStoreState>((set, get) => {
  const apply = (partial: Partial<PersistedLayoutState>) => {
    const next: PersistedLayoutState = {
      ...pickPersisted(get()),
      ...partial,
    };
    set(partial);
    persistLayout(next);
  };

  return {
    ...initialLayout,

    setPrimarySidebarOpen: (open) => apply({ primarySidebarOpen: open }),
    togglePrimarySidebar: () => apply({ primarySidebarOpen: !get().primarySidebarOpen }),
    setPrimarySidebarView: (view) => apply({ primarySidebarView: view }),
    selectPrimarySidebarView: (view) => {
      const { primarySidebarOpen, primarySidebarView } = get();
      if (primarySidebarOpen && primarySidebarView === view) {
        apply({ primarySidebarOpen: false });
      } else {
        apply({ primarySidebarOpen: true, primarySidebarView: view });
      }
    },
    openExplorer: () => apply({ primarySidebarOpen: true, primarySidebarView: "explorer" }),
    setPrimarySidebarWidth: (widthPx) => {
      const clamped = clampPx(
        widthPx,
        LAYOUT_BOUNDS.primarySidebar.min,
        LAYOUT_BOUNDS.primarySidebar.max,
        LAYOUT_BOUNDS.primarySidebar.default
      );
      if (clamped === get().primarySidebarWidth) return;
      apply({ primarySidebarWidth: clamped });
    },

    setBottomPanelOpen: (open) => apply({ bottomPanelOpen: open }),
    toggleBottomPanel: () => apply({ bottomPanelOpen: !get().bottomPanelOpen }),
    setBottomPanelTab: (tab) => apply({ bottomPanelTab: tab }),
    toggleBottomPanelTab: (tab) => {
      const { bottomPanelOpen, bottomPanelTab } = get();
      if (!bottomPanelOpen) {
        apply({ bottomPanelOpen: true, bottomPanelTab: tab });
      } else if (bottomPanelTab !== tab) {
        apply({ bottomPanelTab: tab });
      } else {
        apply({ bottomPanelOpen: false });
      }
    },
    setBottomPanelHeight: (heightPx) => {
      const clamped = clampPx(
        heightPx,
        LAYOUT_BOUNDS.bottomPanel.min,
        LAYOUT_BOUNDS.bottomPanel.max,
        LAYOUT_BOUNDS.bottomPanel.default
      );
      if (clamped === get().bottomPanelHeight) return;
      apply({ bottomPanelHeight: clamped });
    },

    setSecondarySidebarOpen: (open) => apply({ secondarySidebarOpen: open }),
    toggleSecondarySidebar: () => apply({ secondarySidebarOpen: !get().secondarySidebarOpen }),
    setSecondarySidebarWidth: (widthPx) => {
      const clamped = clampPx(
        widthPx,
        LAYOUT_BOUNDS.secondarySidebar.min,
        LAYOUT_BOUNDS.secondarySidebar.max,
        LAYOUT_BOUNDS.secondarySidebar.default
      );
      if (clamped === get().secondarySidebarWidth) return;
      apply({ secondarySidebarWidth: clamped });
    },

    resetLayout: () => apply({ ...DEFAULT_LAYOUT }),
  };
});

// Hydrate from tauri-plugin-store when running inside Tauri desktop host
// (mirrors src/styles/theme.ts anti-flicker hydration pattern)
if (typeof window !== "undefined" && isTauriRuntime()) {
  void loadStore(SETTINGS_STORE_FILE)
    .then((store) => store.get<unknown>(LAYOUT_STORAGE_KEY))
    .then((saved) => {
      if (!saved || hasLocalMutation) return;
      const hydrated = sanitizeLayout(saved);
      useLayoutStore.setState(hydrated);
      try {
        window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(hydrated));
      } catch {
        // Ignore storage errors
      }
    })
    .catch(() => {
      // Fall back to localStorage / default
    });
}
