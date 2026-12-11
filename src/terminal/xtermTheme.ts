import type { ITheme } from "@xterm/xterm";
import type { ThemeId } from "../styles/theme";

interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseColor(raw: string): RgbaColor | null {
  const value = raw.trim();
  if (!value) return null;

  if (value.startsWith("#")) {
    const hex = value.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : { r, g, b, a: 1 };
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) || Number.isNaN(a)
        ? null
        : { r, g, b, a };
    }
    return null;
  }

  const rgbaMatch = value.match(
    /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)$/i
  );
  if (rgbaMatch) {
    const r = Math.round(Number(rgbaMatch[1]));
    const g = Math.round(Number(rgbaMatch[2]));
    const b = Math.round(Number(rgbaMatch[3]));
    const a = rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1;
    if ([r, g, b, a].some((n) => Number.isNaN(n))) return null;
    return { r, g, b, a };
  }

  return null;
}

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, "0");
}

function rgbaToHex(c: RgbaColor): string {
  return `#${toHexByte(c.r)}${toHexByte(c.g)}${toHexByte(c.b)}`;
}

/**
 * Alpha-composites a potentially translucent CSS token (e.g. Vogue's rgba(12,12,12,0.03))
 * over an opaque base surface so xterm.js canvas receives an exact opaque color match.
 */
function resolveOpaqueColor(fgRaw: string, bgRaw: string): string {
  const fg = parseColor(fgRaw);
  const bg = parseColor(bgRaw);
  if (!fg) return bg ? rgbaToHex(bg) : fgRaw.trim();
  if (fg.a >= 0.999 || !bg) return rgbaToHex(fg);

  const alpha = Math.max(0, Math.min(1, fg.a));
  return rgbaToHex({
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
    a: 1,
  });
}

function readCssVar(styles: CSSStyleDeclaration, name: string): string {
  return styles.getPropertyValue(name).trim();
}

export function resolveTerminalFontFamily(): string {
  if (typeof window === "undefined") {
    return '"JetBrains Mono", monospace';
  }
  const styles = window.getComputedStyle(document.documentElement);
  const font = readCssVar(styles, "--font-mono");
  return font || '"JetBrains Mono", monospace';
}

/**
 * Derives the xterm.js ITheme strictly from the active theme's semantic CSS variables
 * declared in src/styles/index.css (no hardcoded colors).
 */
export function buildXtermTheme(theme: ThemeId): ITheme {
  if (typeof window === "undefined") {
    return {};
  }

  const styles = window.getComputedStyle(document.documentElement);
  const surface = readCssVar(styles, "--surface");
  const terminalBg = resolveOpaqueColor(readCssVar(styles, "--terminal-bg") || surface, surface);
  const terminalText = resolveOpaqueColor(readCssVar(styles, "--terminal-text"), terminalBg);
  const terminalMuted = resolveOpaqueColor(readCssVar(styles, "--terminal-muted"), terminalBg);
  const terminalError = resolveOpaqueColor(readCssVar(styles, "--terminal-error"), terminalBg);
  const ink = resolveOpaqueColor(readCssVar(styles, "--ink"), terminalBg);
  const inkSoft = resolveOpaqueColor(readCssVar(styles, "--ink-soft"), terminalBg);
  const inkMuted = resolveOpaqueColor(readCssVar(styles, "--ink-muted"), terminalBg);
  const accent = resolveOpaqueColor(readCssVar(styles, "--accent"), terminalBg);
  const accentInk = resolveOpaqueColor(readCssVar(styles, "--accent-ink"), surface);
  const ruleStrong = resolveOpaqueColor(readCssVar(styles, "--rule-strong"), terminalBg);
  const statusRunning = resolveOpaqueColor(readCssVar(styles, "--status-running"), terminalBg);
  const statusSuccess = resolveOpaqueColor(readCssVar(styles, "--status-success"), terminalBg);
  const statusError = resolveOpaqueColor(readCssVar(styles, "--status-error"), terminalBg);
  const selection = resolveOpaqueColor(readCssVar(styles, "--selection"), terminalBg);
  const selectionInk = resolveOpaqueColor(readCssVar(styles, "--selection-ink"), surface);
  const caret = resolveOpaqueColor(readCssVar(styles, "--caret"), terminalBg);
  const opaqueSurface = resolveOpaqueColor(surface, surface);

  if (theme === "synthwave") {
    return {
      background: terminalBg,
      foreground: terminalText,
      cursor: caret,
      cursorAccent: opaqueSurface,
      selectionBackground: selection,
      selectionForeground: selectionInk,
      selectionInactiveBackground: ruleStrong,
      black: opaqueSurface,
      red: statusError,
      green: statusSuccess,
      yellow: statusRunning,
      blue: ruleStrong,
      magenta: accent,
      cyan: statusSuccess,
      white: inkSoft,
      brightBlack: inkMuted,
      brightRed: accent,
      brightGreen: statusSuccess,
      brightYellow: statusRunning,
      brightBlue: inkSoft,
      brightMagenta: accent,
      brightCyan: statusSuccess,
      brightWhite: terminalText,
    };
  }

  if (theme === "bauhaus") {
    return {
      background: terminalBg,
      foreground: terminalText,
      cursor: caret,
      cursorAccent: accentInk,
      selectionBackground: selection,
      selectionForeground: selectionInk,
      selectionInactiveBackground: inkMuted,
      black: ink,
      red: statusError,
      green: accent,
      yellow: statusRunning,
      blue: accent,
      magenta: terminalError,
      cyan: inkSoft,
      white: inkMuted,
      brightBlack: inkMuted,
      brightRed: statusError,
      brightGreen: accent,
      brightYellow: statusRunning,
      brightBlue: accent,
      brightMagenta: statusError,
      brightCyan: ink,
      brightWhite: inkSoft,
    };
  }

  // Vogue Editorial: strictly 3-hue Jet / Ivory / Crimson palette from semantic tokens
  return {
    background: terminalBg,
    foreground: terminalText,
    cursor: caret,
    cursorAccent: opaqueSurface,
    selectionBackground: selection,
    selectionForeground: selectionInk,
    selectionInactiveBackground: ruleStrong,
    black: ink,
    red: terminalError,
    green: ink,
    yellow: inkSoft,
    blue: ink,
    magenta: accent,
    cyan: inkSoft,
    white: terminalMuted,
    brightBlack: terminalMuted,
    brightRed: accent,
    brightGreen: inkSoft,
    brightYellow: inkMuted,
    brightBlue: inkSoft,
    brightMagenta: accent,
    brightCyan: inkMuted,
    brightWhite: inkSoft,
  };
}
