import { createHighlighter, type Highlighter } from "shiki";

export const PRELOADED_SHIKI_LANGS = [
  "typescript",
  "tsx",
  "javascript",
  "jsx",
  "rust",
  "bash",
  "sh",
  "json",
  "css",
  "html",
  "markdown",
  "python",
  "toml",
  "yaml",
  "diff",
] as const;

let highlighterPromise: Promise<Highlighter> | null = null;

export function getSharedHighlighter(): Promise<Highlighter> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighter({
      themes: ["min-light", "synthwave-84"],
      langs: [...PRELOADED_SHIKI_LANGS],
    });
  }
  return highlighterPromise;
}

export function detectLanguageFromPath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const base = (normalized.split("/").pop() ?? "").toLowerCase();
  if (base === "dockerfile") return "dockerfile";
  if (base === "makefile") return "makefile";
  if (base === ".gitignore" || base.startsWith(".env")) return "bash";

  const ext = base.includes(".") ? base.split(".").pop() ?? "" : "";
  switch (ext) {
    case "ts":
    case "mts":
    case "cts":
      return "typescript";
    case "tsx":
      return "tsx";
    case "js":
    case "mjs":
    case "cjs":
      return "javascript";
    case "jsx":
      return "jsx";
    case "rs":
      return "rust";
    case "json":
    case "jsonc":
      return "json";
    case "toml":
      return "toml";
    case "yaml":
    case "yml":
      return "yaml";
    case "md":
    case "mdx":
      return "markdown";
    case "css":
    case "scss":
      return "css";
    case "html":
    case "htm":
    case "svg":
    case "xml":
      return "html";
    case "sh":
    case "bash":
    case "zsh":
      return "bash";
    case "py":
    case "pyi":
      return "python";
    case "diff":
    case "patch":
      return "diff";
    default:
      return "text";
  }
}
