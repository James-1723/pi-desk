import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    borderRadius: {
      none: "0px",
      control: "var(--radius-control)",
      full: "9999px",
    },
    boxShadow: {
      none: "none",
      glow: "var(--glow)",
      "glow-running": "var(--glow-running)",
      "glow-focus": "var(--glow-focus)",
    },
    extend: {
      colors: {
        surface: "var(--surface)",
        "surface-subtle": "var(--surface-subtle)",
        "surface-elevated": "var(--surface-elevated)",
        "surface-raised": "var(--surface-raised)",
        ink: "var(--ink)",
        "ink-soft": "var(--ink-soft)",
        "ink-muted": "var(--ink-muted)",
        accent: "var(--accent)",
        "accent-ink": "var(--accent-ink)",
        "accent-soft": "var(--accent-soft)",
        rule: "var(--rule)",
        "rule-strong": "var(--rule-strong)",
        "splitter-hover": "var(--splitter-hover)",
        "status-running": "var(--status-running)",
        "status-running-ink": "var(--status-running-ink)",
        "status-success": "var(--status-success)",
        "status-success-ink": "var(--status-success-ink)",
        "status-error": "var(--status-error)",
        "status-error-ink": "var(--status-error-ink)",
        "diff-bg": "var(--diff-bg)",
        "diff-text": "var(--diff-text)",
        "diff-meta-bg": "var(--diff-meta-bg)",
        "diff-meta-text": "var(--diff-meta-text)",
        "diff-hunk-bg": "var(--diff-hunk-bg)",
        "diff-hunk-text": "var(--diff-hunk-text)",
        "diff-add-bg": "var(--diff-add-bg)",
        "diff-add-border": "var(--diff-add-border)",
        "diff-add-text": "var(--diff-add-text)",
        "diff-del-bg": "var(--diff-del-bg)",
        "diff-del-border": "var(--diff-del-border)",
        "diff-del-text": "var(--diff-del-text)",
        "diff-context-text": "var(--diff-context-text)",
        "terminal-bg": "var(--terminal-bg)",
        "terminal-header-bg": "var(--terminal-header-bg)",
        "terminal-text": "var(--terminal-text)",
        "terminal-muted": "var(--terminal-muted)",
        "terminal-error": "var(--terminal-error)",
      },
      fontFamily: {
        display: ["var(--font-display)"],
        ui: ["var(--font-ui)"],
        sans: ["var(--font-ui)"],
        mono: ["var(--font-mono)"],
      },
      fontSize: {
        display: ["44px", { lineHeight: "1.06", letterSpacing: "-0.02em" }],
        h1: ["30px", { lineHeight: "1.12", letterSpacing: "-0.015em" }],
        h2: ["20px", { lineHeight: "1.2", letterSpacing: "-0.01em" }],
        h3: ["16px", { lineHeight: "1.25", letterSpacing: "-0.01em" }],
        body: ["var(--font-size-body)", { lineHeight: "1.6" }],
        mono: ["13px", { lineHeight: "1.5" }],
        caption: ["12px", { lineHeight: "1.45" }],
        label: ["11px", { lineHeight: "1.2" }],
      },
      transitionTimingFunction: {
        theme: "var(--theme-ease)",
      },
      transitionDuration: {
        theme: "var(--theme-dur)",
      },
      keyframes: {
        "bauhaus-blink": {
          "0%, 49%": { opacity: "1" },
          "50%, 100%": { opacity: "0.15" },
        },
        "editorial-hairline": {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(260%)" },
        },
        "synthwave-pulse": {
          "0%, 100%": { opacity: "1", boxShadow: "var(--glow-running)" },
          "50%": { opacity: "0.55", boxShadow: "none" },
        },
      },
      animation: {
        "bauhaus-blink": "bauhaus-blink 0.9s steps(1, end) infinite",
        "editorial-hairline": "editorial-hairline 1.6s cubic-bezier(0.4, 0, 0.2, 1) infinite",
        "synthwave-pulse": "synthwave-pulse 1.5s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
