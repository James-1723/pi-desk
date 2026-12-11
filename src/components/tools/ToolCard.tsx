import { useState } from "react";
import { usePiStore, type ToolCallRecord } from "../../store/usePiStore";
import { useTheme } from "../../styles/theme";
import { DiffViewer } from "./DiffViewer";

interface ToolCardProps {
  tool: ToolCallRecord;
  toolNumber?: number;
}

export function ToolCard({ tool, toolNumber: explicitToolNumber }: ToolCardProps) {
  const { isVogue, isSynthwave } = useTheme();
  // Per spec: `read` content collapsed by default; errors/edit/write/bash can expand clearly
  const isRead = tool.toolName === "read";
  const isWriteOrEdit = tool.toolName === "write" || tool.toolName === "edit";
  const isBash = tool.toolName === "bash";

  const [expanded, setExpanded] = useState<boolean>(() => !isRead);

  // Deterministic 1-based editorial numbering (N° 01, N° 02, ...) without breaking existing ToolCardProps
  const storeToolNumber = usePiStore((s) => {
    if (explicitToolNumber !== undefined) return explicitToolNumber;
    let seq = 0;
    const seen = new Set<string>();
    for (const msg of s.messages) {
      for (const blk of msg.blocks) {
        if (blk.type === "toolCall" && blk.toolCallId && !seen.has(blk.toolCallId)) {
          seen.add(blk.toolCallId);
          seq += 1;
          if (blk.toolCallId === tool.toolCallId) return seq;
        }
      }
    }
    const idx = Object.keys(s.toolCalls).indexOf(tool.toolCallId);
    return idx >= 0 ? idx + 1 : 1;
  });

  const toolNumber = explicitToolNumber ?? storeToolNumber;

  const paddedNumber = String(toolNumber).padStart(2, "0");
  const formattedNumber = `N° ${paddedNumber}`;
  const synthwaveTag = `${paddedNumber} · ${tool.toolName.toUpperCase()}`;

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

  // =========================================================================
  // Synthwave 1984 Outrun Tool Card (01 · READ, 02 · BASH header, <=2px radius)
  // - running: yellow pulsing glow lamp
  // - success: cyan lamp
  // - error: pink lamp
  // =========================================================================
  if (isSynthwave) {
    const isError = tool.status === "error";
    const isRunning = tool.status === "running";

    return (
      <div className="my-2.5 border border-rule-strong rounded-control bg-surface-raised overflow-hidden">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((e) => !e)}
          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left bg-surface-raised hover:bg-surface-subtle theme-interactive"
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span
              aria-hidden="true"
              className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                isError
                  ? "bg-status-error theme-glow"
                  : isRunning
                    ? "bg-status-running animate-synthwave-pulse theme-glow-running"
                    : "bg-status-success"
              }`}
            />

            <span
              className={`font-display font-bold text-[12px] tracking-[0.12em] uppercase shrink-0 ${
                isError
                  ? "text-status-error"
                  : isRunning
                    ? "text-status-running"
                    : "text-status-success"
              }`}
            >
              {synthwaveTag}
            </span>

            <span className="font-mono text-mono text-ink flex-1 min-w-0 truncate">
              {filePath || tool.toolCallId}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {lineRangeLabel && (
              <span className="font-mono text-label text-ink-muted">{lineRangeLabel}</span>
            )}

            {isBash && tool.exitCode !== undefined && tool.exitCode !== null && (
              <span
                className={`theme-label ${
                  tool.exitCode === 0 ? "text-status-success" : "text-status-error"
                }`}
              >
                EXIT {tool.exitCode}
              </span>
            )}

            {typeof tool.durationMs === "number" && (
              <span className="font-mono text-label text-ink-muted hidden sm:inline">
                {tool.durationMs}ms
              </span>
            )}

            <span className="theme-label text-ink-muted">{expanded ? "HIDE" : "SHOW"}</span>
          </div>
        </button>

        {expanded && (
          <div className="border-t border-rule bg-terminal-bg">
            {isWriteOrEdit && tool.diffText ? (
              <DiffViewer diffText={tool.diffText} />
            ) : isBash ? (
              <div className="bg-terminal-bg text-terminal-text">
                <div className="px-4 py-2 border-b border-rule bg-terminal-header-bg font-mono text-caption flex items-center justify-between gap-2">
                  <span className="truncate text-ink-soft">$ {String(tool.args.command ?? "")}</span>
                  {tool.exitCode !== undefined && tool.exitCode !== null && (
                    <span
                      className={`theme-label shrink-0 ${
                        tool.exitCode === 0 ? "text-status-success" : "text-terminal-error"
                      }`}
                    >
                      EXIT {tool.exitCode}
                    </span>
                  )}
                </div>
                <pre
                  className={`m-0 p-4 font-mono text-mono overflow-x-auto max-h-72 whitespace-pre-wrap break-words ${
                    isError ? "text-terminal-error" : "text-terminal-text"
                  }`}
                >
                  {tool.outputText || (isRunning ? "Running command…" : "(no output)")}
                </pre>
              </div>
            ) : (
              <pre className="m-0 p-4 font-mono text-mono bg-terminal-bg text-terminal-text overflow-x-auto max-h-72 whitespace-pre-wrap break-words">
                {tool.outputText ||
                  (isRunning ? "Executing tool…" : JSON.stringify(tool.args, null, 2))}
              </pre>
            )}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // Vogue Editorial Tool Entry (Unboxed, 1px hairline separated, N° XX header)
  // - error: Crimson
  // - running: Jet + italic "in progress" + 1px hairline animation
  // - success: Jet solid small dot + N° number
  // =========================================================================
  if (isVogue) {
    const isError = tool.status === "error";
    const isRunning = tool.status === "running";

    return (
      <div className="my-2 border-t border-b border-rule bg-surface">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((e) => !e)}
          className="w-full py-2.5 px-1 flex items-center justify-between gap-3 text-left bg-surface hover:bg-surface-subtle theme-interactive"
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {isError ? (
              <>
                <span
                  aria-hidden="true"
                  className="inline-block w-1.5 h-1.5 rounded-full bg-status-error shrink-0"
                />
                <span className="font-display text-[14px] text-status-error shrink-0">
                  {formattedNumber}
                </span>
                <span className="theme-label text-status-error shrink-0">ERROR</span>
              </>
            ) : isRunning ? (
              <>
                <span className="font-display text-[14px] text-status-running shrink-0">
                  {formattedNumber}
                </span>
                <span className="font-display italic text-[13px] text-status-running shrink-0">
                  in progress
                </span>
              </>
            ) : (
              <>
                <span
                  aria-hidden="true"
                  className="inline-block w-1.5 h-1.5 rounded-full bg-status-success shrink-0"
                />
                <span className="font-display text-[14px] text-ink shrink-0">
                  {formattedNumber}
                </span>
              </>
            )}

            <span className="text-ink-muted text-label shrink-0" aria-hidden="true">
              ·
            </span>

            <span
              className={`theme-label shrink-0 ${
                isError ? "text-status-error" : "text-ink-muted"
              }`}
            >
              {tool.toolName.toUpperCase()}
            </span>

            <span className="font-mono text-mono text-ink flex-1 min-w-0 truncate">
              {filePath || tool.toolCallId}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {lineRangeLabel && (
              <span className="font-mono text-label text-ink-muted">{lineRangeLabel}</span>
            )}

            {isBash && tool.exitCode !== undefined && tool.exitCode !== null && (
              <span
                className={`theme-label ${
                  tool.exitCode === 0 ? "text-ink-muted" : "text-status-error"
                }`}
              >
                EXIT {tool.exitCode}
              </span>
            )}

            {typeof tool.durationMs === "number" && (
              <span className="font-mono text-label text-ink-muted hidden sm:inline">
                {tool.durationMs}ms
              </span>
            )}

            <span className="theme-label text-ink-muted">{expanded ? "HIDE" : "SHOW"}</span>
          </div>
        </button>

        {/* 1px hairline animation when running */}
        {isRunning && (
          <div className="editorial-hairline-track" aria-hidden="true">
            <div className="editorial-hairline-bar" />
          </div>
        )}

        {/* Collapsible Body */}
        {expanded && (
          <div className="border-t border-rule bg-terminal-bg">
            {isWriteOrEdit && tool.diffText ? (
              <DiffViewer diffText={tool.diffText} />
            ) : isBash ? (
              <div className="text-terminal-text">
                <div className="px-4 py-2 border-b border-rule bg-terminal-header-bg font-mono text-caption flex items-center justify-between gap-2">
                  <span className="truncate text-ink-soft">$ {String(tool.args.command ?? "")}</span>
                  {tool.exitCode !== undefined && tool.exitCode !== null && (
                    <span
                      className={`theme-label shrink-0 ${
                        tool.exitCode === 0 ? "text-terminal-muted" : "text-terminal-error"
                      }`}
                    >
                      EXIT {tool.exitCode}
                    </span>
                  )}
                </div>
                <pre
                  className={`m-0 p-4 font-mono text-mono overflow-x-auto max-h-72 whitespace-pre-wrap break-words ${
                    isError ? "text-terminal-error" : "text-terminal-text"
                  }`}
                >
                  {tool.outputText || (isRunning ? "Running command…" : "(no output)")}
                </pre>
              </div>
            ) : (
              <pre className="m-0 p-4 font-mono text-mono text-terminal-text overflow-x-auto max-h-72 whitespace-pre-wrap break-words">
                {tool.outputText ||
                  (isRunning ? "Executing tool…" : JSON.stringify(tool.args, null, 2))}
              </pre>
            )}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // Bauhaus 1923 Tool Card (Preserved via Semantic Tokens)
  // =========================================================================
  const statusBlockClass =
    tool.status === "error"
      ? "bg-status-error text-status-error-ink"
      : tool.status === "running"
        ? "bg-status-running text-status-running-ink"
        : "bg-status-success text-status-success-ink";

  const statusLabel =
    tool.status === "error" ? "ERR" : tool.status === "running" ? "RUN" : "OK";

  return (
    <div className="border-2 border-rule-strong bg-surface-elevated my-2">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((e) => !e)}
        className="w-full flex items-stretch text-left bg-surface hover:bg-ink hover:text-accent-ink theme-interactive group"
      >
        <span className="px-2.5 py-1.5 bg-ink text-accent-ink theme-label shrink-0 flex items-center">
          {tool.toolName.toUpperCase()}
        </span>

        <span
          className={`px-2 py-1.5 theme-label border-r border-rule shrink-0 flex items-center gap-1.5 ${statusBlockClass}`}
        >
          <span
            aria-hidden="true"
            className={`inline-block w-2 h-2 rounded-full border border-rule ${
              tool.status === "running"
                ? "bg-ink animate-bauhaus-blink"
                : "bg-surface-elevated"
            }`}
          />
          {statusLabel}
        </span>

        <span className="px-3 py-1.5 font-mono text-mono flex-1 min-w-0 truncate">
          {filePath || tool.toolCallId}
        </span>

        {lineRangeLabel && (
          <span className="px-2 py-1.5 border-l border-rule font-mono text-label shrink-0 flex items-center">
            {lineRangeLabel}
          </span>
        )}

        {isBash && tool.exitCode !== undefined && tool.exitCode !== null && (
          <span
            className={`px-2 py-1.5 border-l border-rule font-mono text-label font-bold shrink-0 flex items-center ${
              tool.exitCode === 0
                ? "bg-status-success text-status-success-ink"
                : "bg-status-error text-status-error-ink"
            }`}
          >
            EXIT {tool.exitCode}
          </span>
        )}

        {typeof tool.durationMs === "number" && (
          <span className="px-2 py-1.5 border-l border-rule font-mono text-label shrink-0 hidden sm:flex items-center">
            {tool.durationMs}ms
          </span>
        )}

        <span className="px-2.5 py-1.5 border-l border-rule theme-label shrink-0 flex items-center">
          {expanded ? "▲" : "▼"}
        </span>
      </button>

      {expanded && (
        <div className="border-t-2 border-rule-strong bg-terminal-bg">
          {isWriteOrEdit && tool.diffText ? (
            <DiffViewer diffText={tool.diffText} />
          ) : isBash ? (
            <div className="bg-terminal-bg text-terminal-text">
              <div className="px-3 py-1.5 border-b border-rule bg-terminal-header-bg font-mono text-caption font-bold flex items-center justify-between gap-2">
                <span className="truncate">$ {String(tool.args.command ?? "")}</span>
                {tool.exitCode !== undefined && tool.exitCode !== null && (
                  <span className="theme-label shrink-0">EXIT CODE: {tool.exitCode}</span>
                )}
              </div>
              <pre className="m-0 p-3 font-mono text-mono bg-terminal-bg text-terminal-text overflow-x-auto max-h-72 whitespace-pre-wrap break-words">
                {tool.outputText || (tool.status === "running" ? "Running command…" : "(no output)")}
              </pre>
            </div>
          ) : (
            <pre className="m-0 p-3 font-mono text-mono bg-terminal-bg text-terminal-text overflow-x-auto max-h-72 whitespace-pre-wrap break-words">
              {tool.outputText ||
                (tool.status === "running" ? "Executing tool…" : JSON.stringify(tool.args, null, 2))}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
