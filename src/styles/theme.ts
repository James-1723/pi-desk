import { load as loadStore } from "@tauri-apps/plugin-store";
import { useSyncExternalStore } from "react";
import { isTauriRuntime } from "../pi/transport";

export type ThemeId = "vogue" | "bauhaus" | "synthwave";

const THEME_STORAGE_KEY = "luther_theme";
const SETTINGS_STORE_FILE = "luther-settings.json";
const DEFAULT_THEME: ThemeId = "vogue";

export const THEME_ORDER: readonly ThemeId[] = ["vogue", "bauhaus", "synthwave"] as const;

export function getNextTheme(current: ThemeId): ThemeId {
  const idx = THEME_ORDER.indexOf(current);
  return THEME_ORDER[(idx + 1) % THEME_ORDER.length];
}

function isValidTheme(value: unknown): value is ThemeId {
  return value === "vogue" || value === "bauhaus" || value === "synthwave";
}

function readInitialTheme(): ThemeId {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidTheme(saved)) return saved;
  } catch {
    // Ignore storage access errors
  }
  const attr = document.documentElement.getAttribute("data-theme");
  if (isValidTheme(attr)) return attr;
  return DEFAULT_THEME;
}

let currentTheme: ThemeId = readInitialTheme();
const listeners = new Set<() => void>();

function applyThemeToDom(theme: ThemeId): void {
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.style.colorScheme = theme === "synthwave" ? "dark" : "light";
  }
}

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

// Apply immediately on module evaluation to prevent theme flicker
applyThemeToDom(currentTheme);

// Hydrate from tauri-plugin-store when running inside Tauri desktop host
if (typeof window !== "undefined" && isTauriRuntime()) {
  void loadStore(SETTINGS_STORE_FILE)
    .then((store) => store.get<string>(THEME_STORAGE_KEY))
    .then((saved) => {
      if (isValidTheme(saved) && saved !== currentTheme) {
        currentTheme = saved;
        applyThemeToDom(saved);
        try {
          window.localStorage.setItem(THEME_STORAGE_KEY, saved);
        } catch {
          // ignore
        }
        notify();
      }
    })
    .catch(() => {
      // Fall back to localStorage / default
    });
}

export function getTheme(): ThemeId {
  return currentTheme;
}

export async function setTheme(next: ThemeId): Promise<void> {
  if (!isValidTheme(next)) return;
  currentTheme = next;
  applyThemeToDom(next);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // ignore storage quota errors
  }
  notify();

  if (isTauriRuntime()) {
    try {
      const store = await loadStore(SETTINGS_STORE_FILE);
      await store.set(THEME_STORAGE_KEY, next);
      await store.save();
    } catch {
      // ignore tauri store write failure
    }
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, getTheme, () => DEFAULT_THEME);
  return {
    theme,
    setTheme,
    isVogue: theme === "vogue",
    isBauhaus: theme === "bauhaus",
    isSynthwave: theme === "synthwave",
  };
}
