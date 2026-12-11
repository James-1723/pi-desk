import { useState } from "react";
import { usePiStore, type ChatMessage, type ToolCallRecord } from "../../store/usePiStore";
import { useTheme } from "../../styles/theme";
import { formatTimestamp } from "../../utils/pathFormat";
import { ToolCard } from "../tools/ToolCard";
import { MarkdownRenderer } from "./MarkdownRenderer";

interface ThinkingBlockProps {
  thinking: string;
  isStreaming?: boolean;
}

function ThinkingBlock({ thinking, isStreaming }: ThinkingBlockProps) {
  const { isVogue, isSynthwave } = useTheme();
  // Collapsed by default per spec
  const [open, setOpen] = useState(false);

  if (isSynthwave) {
    return (
      <div className="rounded-control border border-rule bg-surface-raised my-2 overflow-hidden">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="w-full px-3.5 py-2 flex items-center justify-between text-left bg-surface-raised text-ink-soft hover:text-ink theme-interactive"
        >
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className={`inline-block w-2 h-2 rounded-full ${
                isStreaming
                  ? "bg-status-running animate-synthwave-pulse theme-glow-running"
                  : "bg-status-success"
              }`}
            />
            <span className="theme-label text-ink-muted">THINKING</span>
            <span className="font-mono text-label text-ink-muted">
              {thinking.length} chars
            </span>
          </div>
          <span className="theme-label text-ink-muted">{open ? "HIDE" : "SHOW"}</span>
        </button>

        {open && (
          <div className="border-t border-rule py-3 px-4 font-mono text-caption leading-relaxed whitespace-pre-wrap break-words bg-terminal-bg text-ink-soft">
            {thinking || "…"}
          </div>
        )}
      </div>
    );
  }

  if (isVogue) {
    return (
      <div className="border-t border-b border-rule my-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="w-full py-2.5 flex items-center justify-between text-left bg-surface text-ink-soft hover:text-ink theme-interactive"
        >
          <div className="flex items-center gap-2.5">
            {isStreaming ? (
              <span className="font-display italic text-[13px] text-status-running">
                in progress
              </span>
            ) : (
              <span
                aria-hidden="true"
                className="inline-block w-1.5 h-1.5 rounded-full bg-status-success"
              />
            )}
            <span className="theme-label text-ink-muted">THINKING</span>
            <span className="font-mono text-label text-ink-muted">
              {thinking.length} chars
            </span>
          </div>
          <span className="theme-label text-ink-muted">{open ? "HIDE" : "SHOW"}</span>
        </button>

        {isStreaming && (
          <div className="editorial-hairline-track" aria-hidden="true">
            <div className="editorial-hairline-bar" />
          </div>
        )}

        {open && (
          <div className="border-t border-rule py-3.5 px-4 font-mono text-caption leading-relaxed whitespace-pre-wrap break-words bg-surface-subtle text-ink-soft">
            {thinking || "…"}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="border border-rule bg-surface-subtle my-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="group w-full px-2.5 py-1.5 flex items-center justify-between bg-surface text-ink hover:bg-ink hover:text-accent-ink theme-interactive"
      >
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`inline-block w-2 h-2 rounded-full border border-rule ${
              isStreaming ? "bg-status-running animate-bauhaus-blink" : "bg-ink group-hover:bg-surface-elevated"
            }`}
          />
          <span className="theme-label">THINKING</span>
          <span className="font-mono text-label text-ink-muted group-hover:text-accent-ink">
            ({thinking.length} chars)
          </span>
        </div>
        <span className="theme-label">{open ? "HIDE ▲" : "SHOW ▼"}</span>
      </button>
      {open && (
        <div className="border-t border-rule p-3 font-mono text-caption leading-relaxed whitespace-pre-wrap break-words bg-surface-subtle text-ink-soft">
          {thinking || "…"}
        </div>
      )}
    </div>
  );
}

interface AssistantMessageBlockProps {
  message: ChatMessage;
  toolCallsMap?: Record<string, ToolCallRecord>;
}

export function AssistantMessageBlock({ message, toolCallsMap }: AssistantMessageBlockProps) {
  const { isVogue, isSynthwave } = useTheme();
  const storeToolCalls = usePiStore((s) => s.toolCalls);
  const toolCalls = toolCallsMap ?? storeToolCalls;
  const toolOrderKeys = toolCallsMap ? Object.keys(toolCalls) : null;

  const isAborted = message.stopReason === "aborted";
  const isError = message.stopReason === "error";

  // =========================================================================
  // Synthwave 1984 Outrun Assistant Block (clean solid #0D0221 reading surface)
  // =========================================================================
  if (isSynthwave) {
    return (
      <article className="py-4 border-b border-rule">
        <div className="flex items-baseline justify-between gap-4 mb-3.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
            <span
              aria-hidden="true"
              className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                message.isStreaming
                  ? "bg-status-running animate-synthwave-pulse theme-glow-running"
                  : isError || isAborted
                    ? "bg-status-error theme-glow"
                    : "bg-status-success"
              }`}
            />

            <span className="theme-heading text-[12px] text-ink shrink-0">PI AGENT</span>

            {message.model && (
              <>
                <span className="text-rule-strong text-label" aria-hidden="true">
                  /
                </span>
                <span className="font-mono text-label text-ink-muted truncate">
                  {message.model}
                </span>
              </>
            )}

            {message.isStreaming && (
              <span className="theme-label text-status-running">RUNNING</span>
            )}
            {isAborted && (
              <span className="theme-label text-status-error">ABORTED</span>
            )}
            {isError && (
              <span className="theme-label text-status-error">ERROR</span>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0 font-mono text-label text-ink-muted">
            {message.usage && message.usage.totalTokens > 0 && (
              <span className="hidden sm:inline">
                IN {message.usage.input.toLocaleString()} · OUT{" "}
                {message.usage.output.toLocaleString()}
              </span>
            )}
            <span>{formatTimestamp(message.timestamp)}</span>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          {message.blocks.length === 0 && message.isStreaming && (
            <div className="flex items-center gap-2 font-mono text-mono text-ink-soft">
              <span
                aria-hidden="true"
                className="inline-block w-2 h-2 rounded-full bg-status-running animate-synthwave-pulse theme-glow-running"
              />
              <span>Awaiting response stream…</span>
            </div>
          )}

          {message.blocks.map((block, index) => {
            if (block.type === "thinking") {
              return (
                <ThinkingBlock
                  key={`think-${index}`}
                  thinking={block.thinking ?? ""}
                  isStreaming={message.isStreaming}
                />
              );
            }

            if (block.type === "text") {
              if (!block.text?.trim()) return null;
              return <MarkdownRenderer key={`text-${index}`} content={block.text} />;
            }

            if (block.type === "toolCall" && block.toolCallId) {
              const record = toolCalls[block.toolCallId] ?? {
                toolCallId: block.toolCallId,
                toolName: block.toolName ?? "tool",
                args: block.toolArgs ?? {},
                status: "running" as const,
                outputText: "",
                isError: false,
              };
              const explicitNum = toolOrderKeys
                ? Math.max(1, toolOrderKeys.indexOf(block.toolCallId) + 1)
                : undefined;
              return (
                <ToolCard
                  key={`tool-${block.toolCallId}`}
                  tool={record}
                  toolNumber={explicitNum}
                />
              );
            }

            return null;
          })}

          {message.errorMessage && (
            <div
              role="alert"
              className="mt-2 pl-3.5 py-2 rounded-control border border-status-error bg-surface-raised font-mono text-caption text-status-error"
            >
              <span className="theme-label text-status-error mr-2">ERROR</span>
              {message.errorMessage}
            </div>
          )}
        </div>
      </article>
    );
  }

  // =========================================================================
  // Vogue Editorial Assistant Entry (Unboxed, 1px hairline separated)
  // =========================================================================
  if (isVogue) {
    return (
      <article className="py-7 first:pt-2">
        {/* Editorial Byline Strip */}
        <div className="flex items-baseline justify-between gap-4 mb-4">
          <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
            {message.isStreaming ? (
              <span className="font-display italic text-[14px] text-status-running shrink-0">
                in progress
              </span>
            ) : isError || isAborted ? (
              <span
                aria-hidden="true"
                className="inline-block w-1.5 h-1.5 rounded-full bg-status-error shrink-0"
              />
            ) : (
              <span
                aria-hidden="true"
                className="inline-block w-1.5 h-1.5 rounded-full bg-status-success shrink-0"
              />
            )}

            <span className="theme-label text-ink shrink-0">PI AGENT</span>

            {message.model && (
              <>
                <span className="text-ink-muted text-label" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono text-label text-ink-muted truncate">
                  {message.model}
                </span>
              </>
            )}

            {isAborted && (
              <span className="theme-label text-status-error">ABORTED</span>
            )}
            {isError && (
              <span className="theme-label text-status-error">ERROR</span>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0 font-mono text-label text-ink-muted">
            {message.usage && message.usage.totalTokens > 0 && (
              <span className="hidden sm:inline">
                IN {message.usage.input.toLocaleString()} · OUT{" "}
                {message.usage.output.toLocaleString()}
              </span>
            )}
            <span>{formatTimestamp(message.timestamp)}</span>
          </div>
        </div>

        {/* 1px hairline animated sweep while streaming */}
        {message.isStreaming && (
          <div className="editorial-hairline-track mb-4" aria-hidden="true">
            <div className="editorial-hairline-bar" />
          </div>
        )}

        {/* Message Blocks */}
        <div className="flex flex-col gap-3">
          {message.blocks.length === 0 && message.isStreaming && (
            <div className="font-display italic text-[15px] text-ink-soft">
              Awaiting response stream…
            </div>
          )}

          {message.blocks.map((block, index) => {
            if (block.type === "thinking") {
              return (
                <ThinkingBlock
                  key={`think-${index}`}
                  thinking={block.thinking ?? ""}
                  isStreaming={message.isStreaming}
                />
              );
            }

            if (block.type === "text") {
              if (!block.text?.trim()) return null;
              return <MarkdownRenderer key={`text-${index}`} content={block.text} />;
            }

            if (block.type === "toolCall" && block.toolCallId) {
              const record = toolCalls[block.toolCallId] ?? {
                toolCallId: block.toolCallId,
                toolName: block.toolName ?? "tool",
                args: block.toolArgs ?? {},
                status: "running" as const,
                outputText: "",
                isError: false,
              };
              const explicitNum = toolOrderKeys
                ? Math.max(1, toolOrderKeys.indexOf(block.toolCallId) + 1)
                : undefined;
              return (
                <ToolCard
                  key={`tool-${block.toolCallId}`}
                  tool={record}
                  toolNumber={explicitNum}
                />
              );
            }

            return null;
          })}

          {message.errorMessage && (
            <div
              role="alert"
              className="mt-3 pl-4 py-2 border-l border-status-error bg-surface-subtle font-mono text-caption text-status-error"
            >
              <span className="theme-label text-status-error mr-2">ERROR</span>
              {message.errorMessage}
            </div>
          )}
        </div>
      </article>
    );
  }

  // =========================================================================
  // Bauhaus 1923 Assistant Block (Preserved via Semantic Tokens)
  // =========================================================================
  return (
    <article className="border-2 border-rule-strong bg-surface-elevated">
      <div className="px-3.5 py-1.5 border-b-2 border-rule-strong flex items-center justify-between gap-2 bg-surface">
        <div className="flex items-center gap-2 min-w-0">
          <span
            aria-hidden="true"
            className={`inline-block w-2.5 h-2.5 rounded-full border border-rule shrink-0 ${
              message.isStreaming
                ? "bg-status-running animate-bauhaus-blink"
                : isError || isAborted
                  ? "bg-status-error"
                  : "bg-status-success"
            }`}
          />
          <span className="theme-label">PI AGENT</span>
          {message.model && (
            <span className="font-mono text-label text-ink-muted truncate border-l border-rule pl-2">
              {message.model}
            </span>
          )}
          {message.isStreaming && (
            <span className="px-1.5 py-0.5 bg-status-running text-status-running-ink border border-rule theme-label">
              STREAMING
            </span>
          )}
          {isAborted && (
            <span className="px-1.5 py-0.5 bg-status-error text-status-error-ink border border-rule theme-label">
              ABORTED
            </span>
          )}
          {isError && (
            <span className="px-1.5 py-0.5 bg-status-error text-status-error-ink border border-rule theme-label">
              ERROR
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0 font-mono text-label text-ink-muted">
          {message.usage && message.usage.totalTokens > 0 && (
            <span className="hidden sm:inline">
              IN {message.usage.input.toLocaleString()} / OUT{" "}
              {message.usage.output.toLocaleString()}
            </span>
          )}
          <span>{formatTimestamp(message.timestamp)}</span>
        </div>
      </div>

      <div className="p-3.5 flex flex-col gap-2">
        {message.blocks.length === 0 && message.isStreaming && (
          <div className="flex items-center gap-2 font-mono text-mono text-ink-soft">
            <span
              aria-hidden="true"
              className="inline-block w-2.5 h-2.5 bg-status-running border border-rule animate-bauhaus-blink"
            />
            <span>Awaiting response stream…</span>
          </div>
        )}

        {message.blocks.map((block, index) => {
          if (block.type === "thinking") {
            return (
              <ThinkingBlock
                key={`think-${index}`}
                thinking={block.thinking ?? ""}
                isStreaming={message.isStreaming}
              />
            );
          }

          if (block.type === "text") {
            if (!block.text?.trim()) return null;
            return <MarkdownRenderer key={`text-${index}`} content={block.text} />;
          }

          if (block.type === "toolCall" && block.toolCallId) {
            const record = toolCalls[block.toolCallId] ?? {
              toolCallId: block.toolCallId,
              toolName: block.toolName ?? "tool",
              args: block.toolArgs ?? {},
              status: "running" as const,
              outputText: "",
              isError: false,
            };
            const explicitNum = toolOrderKeys
              ? Math.max(1, toolOrderKeys.indexOf(block.toolCallId) + 1)
              : undefined;
            return (
              <ToolCard
                key={`tool-${block.toolCallId}`}
                tool={record}
                toolNumber={explicitNum}
              />
            );
          }

          return null;
        })}

        {message.errorMessage && (
          <div
            role="alert"
            className="mt-2 p-2.5 bg-status-error text-status-error-ink border-2 border-rule-strong font-mono text-caption"
          >
            <span className="theme-label mr-2">ERROR:</span>
            {message.errorMessage}
          </div>
        )}
      </div>
    </article>
  );
}
