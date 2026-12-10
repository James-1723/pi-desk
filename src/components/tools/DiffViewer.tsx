import { useTheme } from "../../styles/theme";

interface DiffViewerProps {
  diffText: string;
}

/**
 * Theme-aware unified diff viewer backed entirely by semantic CSS variables:
 * - Synthwave 1984: deep terminal surface, ink code text, cyan (+) / pink (-) markers
 * - Vogue Editorial: Ivory / Jet (opacity wash for additions) / Crimson (deletions)
 * - Bauhaus 1923: accent blue underline additions / red strikethrough deletions
 */
export function DiffViewer({ diffText }: DiffViewerProps) {
  const { isVogue, isSynthwave } = useTheme();
  const lines = diffText.split("\n");

  if (isSynthwave) {
    return (
      <div className="font-mono text-mono bg-diff-bg text-diff-text overflow-x-auto">
        {lines.map((line, idx) => {
          const isMeta = line.startsWith("--- ") || line.startsWith("+++ ");
          const isHunk = line.startsWith("@@");
          const isAdd = !isMeta && line.startsWith("+");
          const isDel = !isMeta && line.startsWith("-");

          if (isHunk) {
            return (
              <div
                key={idx}
                className="px-4 py-1 border-b border-rule bg-diff-hunk-bg theme-label text-diff-hunk-text whitespace-pre"
              >
                {line}
              </div>
            );
          }

          if (isMeta) {
            return (
              <div
                key={idx}
                className="px-4 py-1 border-b border-rule bg-diff-meta-bg text-diff-meta-text text-caption whitespace-pre"
              >
                {line}
              </div>
            );
          }

          if (isAdd) {
            return (
              <div
                key={idx}
                className="px-4 py-0.5 border-l-2 border-diff-add-border bg-diff-add-bg text-diff-add-text whitespace-pre"
              >
                <span className="text-status-success font-medium mr-1.5">+</span>
                <span>{line.slice(1)}</span>
              </div>
            );
          }

          if (isDel) {
            return (
              <div
                key={idx}
                className="px-4 py-0.5 border-l-2 border-diff-del-border bg-diff-del-bg text-diff-del-text whitespace-pre"
              >
                <span className="text-status-error font-medium mr-1.5">-</span>
                <span className="line-through decoration-status-error decoration-1">
                  {line.slice(1)}
                </span>
              </div>
            );
          }

          return (
            <div
              key={idx}
              className="px-4 py-0.5 border-l-2 border-rule text-diff-context-text whitespace-pre"
            >
              {line}
            </div>
          );
        })}
      </div>
    );
  }

  if (isVogue) {
    return (
      <div className="font-mono text-mono bg-diff-bg text-diff-text overflow-x-auto">
        {lines.map((line, idx) => {
          const isMeta = line.startsWith("--- ") || line.startsWith("+++ ");
          const isHunk = line.startsWith("@@");
          const isAdd = !isMeta && line.startsWith("+");
          const isDel = !isMeta && line.startsWith("-");

          if (isHunk) {
            return (
              <div
                key={idx}
                className="px-4 py-1 border-b border-rule bg-diff-hunk-bg theme-label text-diff-hunk-text whitespace-pre"
              >
                {line}
              </div>
            );
          }

          if (isMeta) {
            return (
              <div
                key={idx}
                className="px-4 py-1 border-b border-rule bg-diff-meta-bg text-diff-meta-text text-caption whitespace-pre"
              >
                {line}
              </div>
            );
          }

          if (isAdd) {
            return (
              <div
                key={idx}
                className="px-4 py-0.5 border-l border-diff-add-border bg-diff-add-bg text-diff-add-text whitespace-pre"
              >
                <span className="font-medium mr-1.5">+</span>
                <span>{line.slice(1)}</span>
              </div>
            );
          }

          if (isDel) {
            return (
              <div
                key={idx}
                className="px-4 py-0.5 border-l border-diff-del-border bg-diff-del-bg text-diff-del-text whitespace-pre"
              >
                <span className="font-medium mr-1.5">-</span>
                <span className="line-through decoration-1">{line.slice(1)}</span>
              </div>
            );
          }

          return (
            <div
              key={idx}
              className="px-4 py-0.5 border-l border-rule text-diff-context-text whitespace-pre"
            >
              {line}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="font-mono text-mono bg-diff-bg text-diff-text overflow-x-auto">
      {lines.map((line, idx) => {
        const isMeta = line.startsWith("--- ") || line.startsWith("+++ ");
        const isHunk = line.startsWith("@@");
        const isAdd = !isMeta && line.startsWith("+");
        const isDel = !isMeta && line.startsWith("-");

        if (isHunk) {
          return (
            <div
              key={idx}
              className="px-3 py-0.5 bg-diff-hunk-bg text-diff-hunk-text theme-label whitespace-pre"
            >
              {line}
            </div>
          );
        }

        if (isMeta) {
          return (
            <div
              key={idx}
              className="px-3 py-0.5 border-b border-rule bg-diff-meta-bg text-diff-meta-text font-bold text-caption whitespace-pre"
            >
              {line}
            </div>
          );
        }

        if (isAdd) {
          return (
            <div
              key={idx}
              className="px-3 py-0.5 border-l-4 border-diff-add-border bg-diff-add-bg text-diff-add-text whitespace-pre"
            >
              <span className="text-accent font-bold mr-1">+</span>
              <span className="underline decoration-accent decoration-2 underline-offset-2">
                {line.slice(1)}
              </span>
            </div>
          );
        }

        if (isDel) {
          return (
            <div
              key={idx}
              className="px-3 py-0.5 border-l-4 border-diff-del-border bg-diff-del-bg text-diff-del-text whitespace-pre"
            >
              <span className="text-status-error font-bold mr-1">-</span>
              <span className="line-through decoration-status-error decoration-2">
                {line.slice(1)}
              </span>
            </div>
          );
        }

        return (
          <div
            key={idx}
            className="px-3 py-0.5 border-l-4 border-diff-bg text-diff-context-text whitespace-pre"
          >
            {line}
          </div>
        );
      })}
    </div>
  );
}
