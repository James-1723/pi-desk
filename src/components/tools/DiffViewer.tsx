interface DiffViewerProps {
  diffText: string;
}

/**
 * Bauhaus unified diff viewer:
 * - Additions: BLUE underline marker (strictly NO green!)
 * - Deletions: RED strikethrough marker
 * - Hunk headers: jet inverted strip
 */
export function DiffViewer({ diffText }: DiffViewerProps) {
  const lines = diffText.split("\n");

  return (
    <div className="font-mono text-mono bg-surface text-jet overflow-x-auto">
      {lines.map((line, idx) => {
        const isMeta = line.startsWith("--- ") || line.startsWith("+++ ");
        const isHunk = line.startsWith("@@");
        const isAdd = !isMeta && line.startsWith("+");
        const isDel = !isMeta && line.startsWith("-");

        if (isHunk) {
          return (
            <div
              key={idx}
              className="px-3 py-0.5 bg-jet text-accent-ink text-label bauhaus-label whitespace-pre"
            >
              {line}
            </div>
          );
        }

        if (isMeta) {
          return (
            <div
              key={idx}
              className="px-3 py-0.5 border-b border-line bg-paper font-bold text-caption whitespace-pre"
            >
              {line}
            </div>
          );
        }

        if (isAdd) {
          return (
            <div
              key={idx}
              className="px-3 py-0.5 border-l-4 border-blue bg-accent-soft whitespace-pre"
            >
              <span className="text-blue font-bold mr-1">+</span>
              <span className="underline decoration-blue decoration-2 underline-offset-2">
                {line.slice(1)}
              </span>
            </div>
          );
        }

        if (isDel) {
          return (
            <div
              key={idx}
              className="px-3 py-0.5 border-l-4 border-red whitespace-pre"
            >
              <span className="text-red font-bold mr-1">-</span>
              <span className="line-through decoration-red decoration-2">
                {line.slice(1)}
              </span>
            </div>
          );
        }

        return (
          <div key={idx} className="px-3 py-0.5 border-l-4 border-surface whitespace-pre">
            {line}
          </div>
        );
      })}
    </div>
  );
}
