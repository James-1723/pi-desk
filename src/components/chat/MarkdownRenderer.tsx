import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { createHighlighter, type Highlighter } from "shiki";
import { useTheme } from "../../styles/theme";

const PRELOADED_LANGS = [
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

function getHighlighter(): Promise<Highlighter> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighter({
      themes: ["min-light", "synthwave-84"],
      langs: [...PRELOADED_LANGS],
    });
  }
  return highlighterPromise;
}

interface ShikiCodeBlockProps {
  language: string;
  code: string;
}

function ShikiCodeBlock({ language, code }: ShikiCodeBlockProps) {
  const { isVogue, isSynthwave } = useTheme();
  const shikiTheme = isSynthwave ? "synthwave-84" : "min-light";
  const [html, setHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    const normalizedLang = language.toLowerCase().trim() || "text";

    getHighlighter()
      .then((hl) => {
        if (!active) return;
        const loaded = hl.getLoadedLanguages();
        const langToUse = loaded.includes(normalizedLang) ? normalizedLang : "text";
        const rendered = hl.codeToHtml(code, {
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
  }, [language, code, shikiTheme]);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  if (isSynthwave) {
    return (
      <div className="my-3 border border-rule-strong rounded-control bg-terminal-bg overflow-hidden">
        <div className="px-3.5 py-1.5 border-b border-rule bg-terminal-header-bg flex items-center justify-between">
          <span className="theme-label text-terminal-muted">
            {language ? language.toUpperCase() : "CODE"}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="theme-label text-ink hover:text-status-success theme-interactive"
          >
            {copied ? "COPIED" : "COPY"}
          </button>
        </div>
        {html ? (
          <div className="theme-shiki" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <pre className="m-0 p-3.5 font-mono text-mono bg-terminal-bg text-terminal-text overflow-x-auto">
            <code>{code}</code>
          </pre>
        )}
      </div>
    );
  }

  if (isVogue) {
    return (
      <div className="my-4 border-t border-b border-rule bg-surface">
        <div className="px-4 py-2 border-b border-rule flex items-center justify-between">
          <span className="theme-label text-ink-muted">
            {language ? language.toUpperCase() : "CODE"}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="theme-label text-ink-soft hover:text-accent theme-interactive"
          >
            {copied ? "COPIED" : "COPY"}
          </button>
        </div>
        {html ? (
          <div className="theme-shiki" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <pre className="m-0 p-4 font-mono text-mono bg-terminal-bg text-terminal-text overflow-x-auto">
            <code>{code}</code>
          </pre>
        )}
      </div>
    );
  }

  return (
    <div className="my-2.5 border-2 border-rule-strong bg-terminal-bg">
      <div className="px-3 py-1 bg-ink text-accent-ink flex items-center justify-between">
        <span className="theme-label">
          {language ? language.toUpperCase() : "CODE"}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="px-1.5 py-0.5 bg-surface-elevated text-ink theme-label hover:bg-accent hover:text-accent-ink theme-interactive"
        >
          {copied ? "COPIED" : "COPY"}
        </button>
      </div>
      {html ? (
        <div className="theme-shiki" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre className="m-0 p-3 font-mono text-mono bg-terminal-bg text-terminal-text overflow-x-auto">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

interface MarkdownRendererProps {
  content: string;
}

export function MarkdownRenderer({ content }: MarkdownRendererProps) {
  const { isVogue, isSynthwave } = useTheme();

  return (
    <div className="theme-markdown text-body text-ink break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children }) {
            const match = /language-([\w-]+)/.exec(className || "");
            const raw = String(children).replace(/\n$/, "");
            const isBlock = Boolean(match) || raw.includes("\n");
            if (!isBlock) {
              return (
                <code
                  className={
                    isSynthwave
                      ? "px-1.5 py-0.5 rounded-control border border-rule bg-surface-subtle font-mono text-caption text-ink"
                      : isVogue
                        ? "px-1.5 py-0.5 bg-surface-subtle border-b border-rule font-mono text-caption text-ink"
                        : "px-1 py-0.5 border border-rule bg-surface-subtle font-mono text-caption"
                  }
                >
                  {children}
                </code>
              );
            }
            return <ShikiCodeBlock language={match?.[1] ?? ""} code={raw} />;
          },
          pre({ children }) {
            return <>{children}</>;
          },
          h1({ children }) {
            return <h1 className="theme-heading text-h1 mt-4 mb-2">{children}</h1>;
          },
          h2({ children }) {
            return <h2 className="theme-heading text-h2 mt-3.5 mb-1.5">{children}</h2>;
          },
          h3({ children }) {
            return <h3 className="theme-heading text-h3 mt-3 mb-1">{children}</h3>;
          },
          a({ href, children }) {
            return (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className={
                  isSynthwave
                    ? "text-status-success underline decoration-1 underline-offset-4 hover:text-accent theme-interactive"
                    : isVogue
                      ? "text-ink underline decoration-1 underline-offset-4 hover:text-accent hover:decoration-accent theme-interactive"
                      : "text-accent underline decoration-2 underline-offset-2 hover:bg-accent hover:text-accent-ink theme-interactive"
                }
              >
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
