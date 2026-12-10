import { useState } from "react";
import { usePiStore, type ChatMessage } from "../../store/usePiStore";
import { formatTimestamp } from "../../utils/pathFormat";
import { ToolCard } from "../tools/ToolCard";
import { MarkdownRenderer } from "./MarkdownRenderer";

interface ThinkingBlockProps {
  thinking: string;
  isStreaming?: boolean;
}

function ThinkingBlock({ thinking, isStreaming }: ThinkingBlockProps) {
  // Collapsed by default per spec
  const [open, setOpen] = useState(false);

  return (
    <div className="border border-line bg-surface my-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="group w-full px-2.5 py-1.5 flex items-center justify-between bg-paper text-jet hover:bg-jet hover:text-accent-ink bauhaus-interactive"
      >
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`inline-block w-2 h-2 rounded-full border border-line ${
              isStreaming ? "bg-yellow animate-bauhaus-blink" : "bg-jet group-hover:bg-elevated"
            }`}
          />
          <span className="bauhaus-label text-label">THINKING</span>
          <span className="font-mono text-label text-ink-muted group-hover:text-accent-ink">
            ({thinking.length} chars)
          </span>
        </div>
        <span className="bauhaus-label text-label">{open ? "HIDE ▲" : "SHOW ▼"}</span>
      </button>
      {open && (
        <div className="border-t border-line p-3 font-mono text-caption leading-relaxed whitespace-pre-wrap break-words bg-surface text-ink-soft">
          {thinking || "…"}
        </div>
      )}
    </div>
  );
}

interface AssistantMessageBlockProps {
  message: ChatMessage;
}

export function AssistantMessageBlock({ message }: AssistantMessageBlockProps) {
  const toolCalls = usePiStore((s) => s.toolCalls);

  const isAborted = message.stopReason === "aborted";
  const isError = message.stopReason === "error";

  return (
    <article className="border-2 border-line-strong bg-elevated">
      {/* Header strip */}
      <div className="px-3.5 py-1.5 border-b-2 border-line-strong flex items-center justify-between gap-2 bg-paper">
        <div className="flex items-center gap-2 min-w-0">
          <span
            aria-hidden="true"
            className={`inline-block w-2.5 h-2.5 rounded-full border border-line shrink-0 ${
              message.isStreaming
                ? "bg-yellow animate-bauhaus-blink"
                : isError || isAborted
                  ? "bg-red"
                  : "bg-blue"
            }`}
          />
          <span className="bauhaus-label text-label">PI AGENT</span>
          {message.model && (
            <span className="font-mono text-label text-ink-muted truncate border-l border-line pl-2">
              {message.model}
            </span>
          )}
          {message.isStreaming && (
            <span className="px-1.5 py-0.5 bg-yellow text-jet border border-line bauhaus-label text-label">
              STREAMING
            </span>
          )}
          {isAborted && (
            <span className="px-1.5 py-0.5 bg-red text-accent-ink border border-line bauhaus-label text-label">
              ABORTED
            </span>
          )}
          {isError && (
            <span className="px-1.5 py-0.5 bg-red text-accent-ink border border-line bauhaus-label text-label">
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

      {/* Message Blocks */}
      <div className="p-3.5 flex flex-col gap-2">
        {message.blocks.length === 0 && message.isStreaming && (
          <div className="flex items-center gap-2 font-mono text-mono text-ink-soft">
            <span
              aria-hidden="true"
              className="inline-block w-2.5 h-2.5 bg-yellow border border-line animate-bauhaus-blink"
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
            return <ToolCard key={`tool-${block.toolCallId}`} tool={record} />;
          }

          return null;
        })}

        {message.errorMessage && (
          <div
            role="alert"
            className="mt-2 p-2.5 bg-red text-accent-ink border-2 border-line-strong font-mono text-caption"
          >
            <span className="bauhaus-label text-label mr-2">ERROR:</span>
            {message.errorMessage}
          </div>
        )}
      </div>
    </article>
  );
}
