import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    borderRadius: {
      none: "0px",
      full: "9999px",
    },
    boxShadow: {
      none: "none",
    },
    extend: {
      colors: {
        surface: "var(--surface)",
        "surface-subtle": "var(--surface-subtle)",
        "surface-elevated": "var(--surface-elevated)",
        ink: "var(--ink)",
        "ink-soft": "var(--ink-soft)",
        "ink-muted": "var(--ink-muted)",
        accent: "var(--accent)",
        "accent-ink": "var(--accent-ink)",
        "accent-soft": "var(--accent-soft)",
        rule: "var(--rule)",
        "rule-strong": "var(--rule-strong)",
        "status-running": "var(--status-running)",
        "status-running-ink": "var(--status-running-ink)",
        "status-success": "var(--status-success)",
        "status-success-ink": "var(--status-success-ink)",
        "status-error": "var(--status-error)",
        "status-error-ink": "var(--status-error-ink)",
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
        body: ["14px", { lineHeight: "1.6" }],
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
      },
      animation: {
        "bauhaus-blink": "bauhaus-blink 0.9s steps(1, end) infinite",
        "editorial-hairline": "editorial-hairline 1.6s cubic-bezier(0.4, 0, 0.2, 1) infinite",
      },
    },
  },
  plugins: [],
};

export default config;
