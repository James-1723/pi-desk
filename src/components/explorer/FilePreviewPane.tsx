import { useEffect, useState } from "react";
import { useExplorerStore, type PreviewFileTab } from "../../store/useExplorerStore";
import { useTheme } from "../../styles/theme";
import { getSharedHighlighter } from "../../utils/shikiHighlighter";

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

interface FilePreviewPaneProps {
  tab: PreviewFileTab;
}

export function FilePreviewPane({ tab }: FilePreviewPaneProps) {
  const { isVogue, isSynthwave } = useTheme();
  const shikiTheme = isSynthwave ? "synthwave-84" : "min-light";
  const attachToPrompt = useExplorerStore((s) => s.attachToPrompt);
  const showFeedback = useExplorerStore((s) => s.showFeedback);

  const [html, setHtml] = useState<string | null>(null);
  const [copiedMode, setCopiedMode] = useState<"path" | "content" | null>(null);

  useEffect(() => {
    let active = true;
    if (tab.loading || tab.error || tab.isBinary) {
      setHtml(null);
      return;
    }

    const normalizedLang = tab.language.toLowerCase().trim() || "text";
    getSharedHighlighter()
      .then((hl) => {
        if (!active) return;
        const loaded = hl.getLoadedLanguages();
        const langToUse = loaded.includes(normalizedLang) ? normalizedLang : "text";
        const rendered = hl.codeToHtml(tab.content, {
          lang: langToUse,
          theme: shikiTheme,
        });
        setHtml(rendered);
      })
      .catch(() => {
        if (active) setHtml(null);
      });

    return () => {
      active = false;
    };
  }, [tab.content, tab.language, tab.loading, tab.error, tab.isBinary, shikiTheme]);

  const handleCopy = (mode: "path" | "content") => {
    const text = mode === "path" ? tab.relativePath : tab.content;
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedMode(mode);
    showFeedback(mode === "path" ? "Copied relative path" : "Copied file content");
    setTimeout(() => setCopiedMode((cur) => (cur === mode ? null : cur)), 1200);
  };

  const headerClass = isSynthwave
    ? "px-5 py-2.5 border-b border-rule bg-terminal-header-bg"
    : isVogue
      ? "px-6 py-2.5 border-b border-rule bg-surface"
      : "px-4 py-2 border-b-2 border-rule-strong bg-surface";

  const actionBtnClass = isSynthwave
    ? "px-2 py-0.5 rounded-control border border-rule-strong bg-surface text-ink theme-label hover:border-status-success hover:text-status-success theme-interactive"
    : isVogue
      ? "px-2 py-0.5 border border-rule bg-surface text-ink-soft theme-label hover:border-ink hover:text-ink theme-interactive"
      : "px-2 py-0.5 border border-rule bg-surface-elevated text-ink theme-label hover:bg-ink hover:text-accent-ink theme-interactive";

  const breadcrumb = tab.relativePath.split("/").join(" / ");

  return (
    <section
      aria-label={`Read-only preview of ${tab.relativePath}`}
      className="flex-1 min-h-0 flex flex-col overflow-hidden bg-terminal-bg"
    >
      {/* File Metadata & Action Header */}
      <div className={`shrink-0 flex items-center justify-between gap-3 flex-wrap ${headerClass}`}>
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span
            className={`px-1.5 py-0.5 theme-label shrink-0 ${
              isSynthwave
                ? "rounded-control border border-rule bg-surface text-status-success"
                : isVogue
                  ? "border border-rule text-ink-muted"
                  : "border border-rule bg-surface-subtle text-ink"
            }`}
          >
            READ-ONLY
          </span>
          <span className="font-mono text-caption text-ink truncate" title={tab.path}>
            {breadcrumb}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden md:inline font-mono text-label text-ink-muted">
            {tab.language.toUpperCase()} · {tab.lineCount}L · {formatFileSize(tab.sizeBytes)}
          </span>
          <button
            type="button"
            onClick={() => attachToPrompt(tab.path)}
            title="Attach this file to the Pi prompt"
            className={actionBtnClass}
          >
            + ATTACH
          </button>
          <button
            type="button"
            onClick={() => handleCopy("path")}
            className={actionBtnClass}
          >
            {copiedMode === "path" ? "COPIED" : "COPY PATH"}
          </button>
          {!tab.isBinary && !tab.error && (
            <button
              type="button"
              onClick={() => handleCopy("content")}
              className={actionBtnClass}
            >
              {copiedMode === "content" ? "COPIED" : "COPY"}
            </button>
          )}
        </div>
      </div>

      {tab.truncated && (
        <div className="shrink-0 px-5 py-1.5 border-b border-rule bg-surface-subtle font-mono text-label text-ink-soft">
          Preview truncated at 512 KB (total {formatFileSize(tab.sizeBytes)}).
        </div>
      )}

      {/* Preview Body */}
      <div className="flex-1 min-h-0 overflow-auto bg-terminal-bg text-terminal-text">
        {tab.loading ? (
          <div className="p-6 font-mono text-caption text-terminal-muted">Loading file…</div>
        ) : tab.error ? (
          <div className="p-6 font-mono text-caption text-status-error">{tab.error}</div>
        ) : tab.isBinary ? (
          <div className="p-8 flex flex-col gap-2">
            <div className="theme-label text-ink-muted">BINARY FILE</div>
            <p className="font-mono text-caption text-terminal-muted m-0">
              Cannot display binary file ({formatFileSize(tab.sizeBytes)}) in text preview. You can
              still attach it to a prompt using <span className="text-ink">+ ATTACH</span>.
            </p>
          </div>
        ) : html ? (
          <div
            className="theme-shiki theme-shiki-numbered min-h-full"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          <pre className="m-0 p-4 font-mono text-mono bg-terminal-bg text-terminal-text overflow-x-auto">
            <code>{tab.content}</code>
          </pre>
        )}
      </div>
    </section>
  );
}
