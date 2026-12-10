import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    borderRadius: {
      none: "var(--taste-radius-control)",
      panel: "var(--taste-radius-panel)",
      full: "9999px",
    },
    boxShadow: {
      none: "none",
    },
    extend: {
      colors: {
        paper: "var(--taste-ground)",
        surface: "var(--taste-surface)",
        elevated: "var(--taste-elevated)",
        jet: "var(--taste-ink)",
        "ink-soft": "var(--taste-ink-soft)",
        "ink-muted": "var(--taste-ink-muted)",
        line: "var(--taste-line)",
        "line-strong": "var(--taste-line-strong)",
        red: "var(--taste-danger)",
        yellow: "var(--taste-warn)",
        blue: "var(--taste-accent)",
        "accent-ink": "var(--taste-accent-ink)",
        "accent-soft": "var(--taste-accent-soft)",
      },
      fontFamily: {
        sans: ["var(--taste-sans)"],
        display: ["var(--taste-sans)"],
        mono: ["var(--taste-mono)"],
      },
      fontSize: {
        display: ["48px", { lineHeight: "1.0", letterSpacing: "-0.04em" }],
        h1: ["28px", { lineHeight: "1.1", letterSpacing: "-0.03em" }],
        h2: ["18px", { lineHeight: "1.2", letterSpacing: "-0.03em" }],
        h3: ["15px", { lineHeight: "1.25", letterSpacing: "-0.02em" }],
        body: ["14px", { lineHeight: "1.55" }],
        mono: ["13px", { lineHeight: "1.5" }],
        caption: ["12px", { lineHeight: "1.4" }],
        label: ["11px", { lineHeight: "1.2", letterSpacing: "0.04em" }],
      },
      transitionTimingFunction: {
        taste: "var(--taste-ease)",
      },
      transitionDuration: {
        taste: "var(--taste-dur)",
      },
      keyframes: {
        "bauhaus-blink": {
          "0%, 49%": { opacity: "1" },
          "50%, 100%": { opacity: "0.15" },
        },
      },
      animation: {
        "bauhaus-blink": "bauhaus-blink 0.9s steps(1, end) infinite",
      },
    },
  },
  plugins: [],
};

export default config;
