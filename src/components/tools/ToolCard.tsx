import { useState } from "react";
import type { ToolCallRecord } from "../../store/usePiStore";
import { DiffViewer } from "./DiffViewer";

interface ToolCardProps {
  tool: ToolCallRecord;
}

export function ToolCard({ tool }: ToolCardProps) {
  // Per spec: `read` content collapsed by default; errors/edit/write/bash can expand clearly
  const isRead = tool.toolName === "read";
  const isWriteOrEdit = tool.toolName === "write" || tool.toolName === "edit";
  const isBash = tool.toolName === "bash";

  const [expanded, setExpanded] = useState<boolean>(() => !isRead);

  const filePath =
    typeof tool.args.path === "string"
      ? tool.args.path
      : typeof tool.args.command === "string"
        ? tool.args.command
        : "";

  const offset = typeof tool.args.offset === "number" ? tool.args.offset : undefined;
  const limit = typeof tool.args.limit === "number" ? tool.args.limit : undefined;
  const lineRangeLabel =
    isRead && (offset !== undefined || limit !== undefined)
      ? `L${offset ?? 1}–${limit !== undefined ? (offset ?? 1) + limit - 1 : "EOF"}`
      : null;

  // Status block semantics: yellow = running, blue = success, red = error
  const statusBlockClass =
    tool.status === "error"
      ? "bg-red text-accent-ink"
      : tool.status === "running"
        ? "bg-yellow text-jet"
        : "bg-blue text-accent-ink";

  const statusLabel =
    tool.status === "error" ? "ERR" : tool.status === "running" ? "RUN" : "OK";

  return (
    <div className="border-2 border-line-strong bg-elevated my-2">
      {/* Tool Header Bar */}
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((e) => !e)}
        className="w-full flex items-stretch text-left bg-paper hover:bg-jet hover:text-accent-ink bauhaus-interactive group"
      >
        {/* Tool Name Block */}
        <span className="px-2.5 py-1.5 bg-jet text-accent-ink bauhaus-label text-label shrink-0 flex items-center">
          {tool.toolName.toUpperCase()}
        </span>

        {/* Solid Status Color Block */}
        <span
          className={`px-2 py-1.5 bauhaus-label text-label border-r border-line shrink-0 flex items-center gap-1.5 ${statusBlockClass}`}
        >
          <span
            aria-hidden="true"
            className={`inline-block w-2 h-2 rounded-full border border-line ${
              tool.status === "running"
                ? "bg-jet animate-bauhaus-blink"
                : "bg-elevated"
            }`}
          />
          {statusLabel}
        </span>

        {/* Path or Command in JetBrains Mono */}
        <span className="px-3 py-1.5 font-mono text-mono flex-1 min-w-0 truncate">
          {filePath || tool.toolCallId}
        </span>

        {/* Line range badge for read */}
        {lineRangeLabel && (
          <span className="px-2 py-1.5 border-l border-line font-mono text-label shrink-0 flex items-center">
            {lineRangeLabel}
          </span>
        )}

        {/* Exit code badge for bash */}
        {isBash && tool.exitCode !== undefined && tool.exitCode !== null && (
          <span
            className={`px-2 py-1.5 border-l border-line font-mono text-label font-bold shrink-0 flex items-center ${
              tool.exitCode === 0 ? "bg-blue text-accent-ink" : "bg-red text-accent-ink"
            }`}
          >
            EXIT {tool.exitCode}
          </span>
        )}

        {/* Duration */}
        {typeof tool.durationMs === "number" && (
          <span className="px-2 py-1.5 border-l border-line font-mono text-label shrink-0 hidden sm:flex items-center">
            {tool.durationMs}ms
          </span>
        )}

        {/* Expand/Collapse chevron */}
        <span className="px-2.5 py-1.5 border-l border-line bauhaus-label text-label shrink-0 flex items-center">
          {expanded ? "▲" : "▼"}
        </span>
      </button>

      {/* Collapsible Body */}
      {expanded && (
        <div className="border-t-2 border-line-strong bg-surface">
          {isWriteOrEdit && tool.diffText ? (
            <DiffViewer diffText={tool.diffText} />
          ) : isBash ? (
            <div className="bg-surface text-jet">
              {/* Command line */}
              <div className="px-3 py-1.5 border-b border-line bg-paper font-mono text-caption font-bold flex items-center justify-between gap-2">
                <span className="truncate">$ {String(tool.args.command ?? "")}</span>
                {tool.exitCode !== undefined && tool.exitCode !== null && (
                  <span className="bauhaus-label text-label shrink-0">
                    EXIT CODE: {tool.exitCode}
                  </span>
                )}
              </div>
              {/* Paper-surface jet-text terminal output (strictly NOT dark theme) */}
              <pre className="m-0 p-3 font-mono text-mono bg-surface text-jet overflow-x-auto max-h-72 whitespace-pre-wrap break-words">
                {tool.outputText || (tool.status === "running" ? "Running command…" : "(no output)")}
              </pre>
            </div>
          ) : (
            <pre className="m-0 p-3 font-mono text-mono bg-surface text-jet overflow-x-auto max-h-72 whitespace-pre-wrap break-words">
              {tool.outputText ||
                (tool.status === "running" ? "Executing tool…" : JSON.stringify(tool.args, null, 2))}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
