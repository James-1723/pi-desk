import { useEffect, useRef, useState } from "react";
import { usePiStore } from "../../store/usePiStore";
import { useTheme } from "../../styles/theme";
import { AssistantMessageBlock } from "./AssistantMessageBlock";
import { UserMessageBlock } from "./UserMessageBlock";

export function ChatStream() {
  const { isVogue } = useTheme();
  const messages = usePiStore((s) => s.messages);
  const toolCalls = usePiStore((s) => s.toolCalls);
  const isStreaming = usePiStore((s) => s.isStreaming);
  const cwd = usePiStore((s) => s.cwd);

  const containerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [autoScrollPaused, setAutoScrollPaused] = useState(false);

  const handleScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setAutoScrollPaused(distanceFromBottom > 48);
  };

  const scrollToLatest = () => {
    setAutoScrollPaused(false);
    bottomRef.current?.scrollIntoView({ behavior: "auto" });
  };

  const lastMsg = messages[messages.length - 1];
  const lastBlockCount = lastMsg?.blocks.length ?? 0;
  const lastTextLen =
    lastMsg?.blocks.reduce(
      (acc, b) => acc + (b.text?.length ?? 0) + (b.thinking?.length ?? 0),
      0
    ) ?? 0;
  const toolCount = Object.keys(toolCalls).length;

  useEffect(() => {
    if (!autoScrollPaused) {
      bottomRef.current?.scrollIntoView({ behavior: "auto" });
    }
  }, [messages.length, lastBlockCount, lastTextLen, toolCount, isStreaming, autoScrollPaused]);

  // =========================================================================
  // Vogue Editorial Chat Stream
  // =========================================================================
  if (isVogue) {
    return (
      <div className="relative flex-1 min-h-0 flex flex-col bg-surface">
        <div
          ref={containerRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto px-6 sm:px-12 py-8 sm:py-10"
        >
          {messages.length === 0 ? (
            <div className="max-w-2xl mx-auto my-12 sm:my-20 flex flex-col gap-8">
              <div className="flex flex-col gap-4">
                <span className="theme-label text-accent">PI EDITORIAL WORKBENCH</span>
                <h1 className="font-display text-display text-ink font-normal m-0">
                  Ready for <em className="italic">instructions</em>
                </h1>
                <div className="h-[1px] w-16 bg-ink" aria-hidden="true" />
                <p className="text-body text-ink-soft max-w-xl m-0">
                  Connected to{" "}
                  <span className="font-mono text-mono text-ink">{cwd}</span>. Compose a
                  prompt below or attach files to inspect code, review diffs, and run commands.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 border-t border-b border-rule divide-y sm:divide-y-0 sm:divide-x divide-rule">
                <div className="py-4 sm:pr-6">
                  <div className="theme-label text-ink-muted mb-1">SEND PROMPT</div>
                  <div className="font-mono text-caption text-ink">⌘↩</div>
                </div>
                <div className="py-4 sm:px-6">
                  <div className="theme-label text-ink-muted mb-1">ABORT RUN</div>
                  <div className="font-mono text-caption text-ink">⌘. / ESC</div>
                </div>
                <div className="py-4 sm:pl-6">
                  <div className="theme-label text-ink-muted mb-1">NEW SESSION</div>
                  <div className="font-mono text-caption text-ink">⌘N</div>
                </div>
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto flex flex-col divide-y divide-rule pb-10">
              {messages.map((msg) =>
                msg.role === "user" ? (
                  <UserMessageBlock key={msg.id} message={msg} />
                ) : (
                  <AssistantMessageBlock key={msg.id} message={msg} />
                )
              )}
              <div ref={bottomRef} className="!border-t-0" />
            </div>
          )}
        </div>

        {autoScrollPaused && (
          <button
            type="button"
            onClick={scrollToLatest}
            className="absolute right-8 bottom-5 px-4 py-2 bg-surface text-ink border border-ink theme-label hover:bg-ink hover:text-accent-ink theme-interactive z-20"
          >
            ↓ LATEST
          </button>
        )}
      </div>
    );
  }

  // =========================================================================
  // Bauhaus 1923 Chat Stream (Preserved via Semantic Tokens)
  // =========================================================================
  return (
    <div className="relative flex-1 min-h-0 flex flex-col bg-surface">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-5 py-5"
      >
        {messages.length === 0 ? (
          <div className="max-w-2xl mx-auto my-8 sm:my-12 border-2 border-rule-strong bg-surface-elevated">
            <div className="grid grid-cols-1 sm:grid-cols-12 border-b-2 border-rule-strong">
              <div className="sm:col-span-4 bg-accent p-6 border-b-2 sm:border-b-0 sm:border-r-2 border-rule-strong flex items-center justify-center">
                <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">
                  <circle
                    cx="36"
                    cy="36"
                    r="28"
                    fill="var(--status-running)"
                    stroke="var(--ink)"
                    strokeWidth="3"
                  />
                  <rect
                    x="24"
                    y="24"
                    width="24"
                    height="24"
                    fill="var(--status-error)"
                    stroke="var(--ink)"
                    strokeWidth="2.5"
                  />
                </svg>
              </div>
              <div className="sm:col-span-8 p-6 flex flex-col justify-center">
                <span className="theme-label text-status-error mb-1">
                  PI RPC WORKBENCH · 1923
                </span>
                <h1 className="theme-heading text-h1 text-ink mb-2">READY FOR INSTRUCTIONS</h1>
                <p className="text-body text-ink-soft">
                  Connected to <span className="font-mono text-mono font-bold text-ink">{cwd}</span>. Send a
                  prompt below or attach files to inspect code, apply diffs, and run commands.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y-2 sm:divide-y-0 sm:divide-x-2 divide-rule-strong bg-surface-subtle text-label font-mono">
              <div className="p-3">
                <div className="theme-label text-ink-soft mb-0.5">SEND PROMPT</div>
                <div className="text-ink font-medium">⌘↩</div>
              </div>
              <div className="p-3">
                <div className="theme-label text-ink-soft mb-0.5">ABORT RUN</div>
                <div className="text-ink font-medium">⌘. / ESC</div>
              </div>
              <div className="p-3">
                <div className="theme-label text-ink-soft mb-0.5">NEW SESSION</div>
                <div className="text-ink font-medium">⌘N</div>
              </div>
            </div>
          </div>
        ) : (
          <div className="max-w-4xl mx-auto flex flex-col gap-4 pb-6">
            {messages.map((msg) =>
              msg.role === "user" ? (
                <UserMessageBlock key={msg.id} message={msg} />
              ) : (
                <AssistantMessageBlock key={msg.id} message={msg} />
              )
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {autoScrollPaused && (
        <button
          type="button"
          onClick={scrollToLatest}
          className="absolute right-6 bottom-4 px-3.5 py-2 bg-status-running text-status-running-ink border-2 border-rule-strong theme-label hover:bg-ink hover:text-accent-ink theme-interactive z-20"
        >
          ↓ LATEST
        </button>
      )}
    </div>
  );
}
