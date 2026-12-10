import { useTheme } from "../../styles/theme";

interface DiffViewerProps {
  diffText: string;
}

/**
 * Theme-aware unified diff viewer:
 * - Vogue Editorial: strictly Ivory / Jet (opacity wash for additions) / Crimson (deletions)
 * - Bauhaus 1923: accent blue underline additions / red strikethrough deletions
 */
export function DiffViewer({ diffText }: DiffViewerProps) {
  const { isVogue } = useTheme();
  const lines = diffText.split("\n");

  if (isVogue) {
    return (
      <div className="font-mono text-mono text-ink overflow-x-auto">
        {lines.map((line, idx) => {
          const isMeta = line.startsWith("--- ") || line.startsWith("+++ ");
          const isHunk = line.startsWith("@@");
          const isAdd = !isMeta && line.startsWith("+");
          const isDel = !isMeta && line.startsWith("-");

          if (isHunk) {
            return (
              <div
                key={idx}
                className="px-4 py-1 border-b border-rule bg-surface theme-label text-ink-muted whitespace-pre"
              >
                {line}
              </div>
            );
          }

          if (isMeta) {
            return (
              <div
                key={idx}
                className="px-4 py-1 border-b border-rule bg-surface text-ink-soft text-caption whitespace-pre"
              >
                {line}
              </div>
            );
          }

          if (isAdd) {
            return (
              <div
                key={idx}
                className="px-4 py-0.5 border-l border-ink bg-accent-soft text-ink whitespace-pre"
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
                className="px-4 py-0.5 border-l border-status-error text-status-error whitespace-pre"
              >
                <span className="font-medium mr-1.5">-</span>
                <span className="line-through decoration-1">{line.slice(1)}</span>
              </div>
            );
          }

          return (
            <div key={idx} className="px-4 py-0.5 border-l border-rule text-ink-soft whitespace-pre">
              {line}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="font-mono text-mono bg-surface-subtle text-ink overflow-x-auto">
      {lines.map((line, idx) => {
        const isMeta = line.startsWith("--- ") || line.startsWith("+++ ");
        const isHunk = line.startsWith("@@");
        const isAdd = !isMeta && line.startsWith("+");
        const isDel = !isMeta && line.startsWith("-");

        if (isHunk) {
          return (
            <div
              key={idx}
              className="px-3 py-0.5 bg-ink text-accent-ink theme-label whitespace-pre"
            >
              {line}
            </div>
          );
        }

        if (isMeta) {
          return (
            <div
              key={idx}
              className="px-3 py-0.5 border-b border-rule bg-surface font-bold text-caption whitespace-pre"
            >
              {line}
            </div>
          );
        }

        if (isAdd) {
          return (
            <div
              key={idx}
              className="px-3 py-0.5 border-l-4 border-accent bg-accent-soft whitespace-pre"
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
              className="px-3 py-0.5 border-l-4 border-status-error whitespace-pre"
            >
              <span className="text-status-error font-bold mr-1">-</span>
              <span className="line-through decoration-status-error decoration-2">
                {line.slice(1)}
              </span>
            </div>
          );
        }

        return (
          <div key={idx} className="px-3 py-0.5 border-l-4 border-surface-subtle whitespace-pre">
            {line}
          </div>
        );
      })}
    </div>
  );
}
