import { useEffect, useRef, useState } from "react";
import { usePiStore } from "../../store/usePiStore";
import { AssistantMessageBlock } from "./AssistantMessageBlock";
import { UserMessageBlock } from "./UserMessageBlock";

export function ChatStream() {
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

  // Auto-scroll when new messages or streaming updates arrive, unless user scrolled up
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

  return (
    <div className="relative flex-1 min-h-0 flex flex-col bg-paper">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-5 py-5"
      >
        {messages.length === 0 ? (
          <div className="max-w-2xl mx-auto my-8 sm:my-12 border-2 border-line-strong bg-elevated">
            <div className="grid grid-cols-1 sm:grid-cols-12 border-b-2 border-line-strong">
              <div className="sm:col-span-4 bg-blue p-6 border-b-2 sm:border-b-0 sm:border-r-2 border-line-strong flex items-center justify-center">
                <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">
                  <circle
                    cx="36"
                    cy="36"
                    r="28"
                    fill="var(--taste-warn)"
                    stroke="var(--taste-ink)"
                    strokeWidth="3"
                  />
                  <rect
                    x="24"
                    y="24"
                    width="24"
                    height="24"
                    fill="var(--taste-danger)"
                    stroke="var(--taste-ink)"
                    strokeWidth="2.5"
                  />
                </svg>
              </div>
              <div className="sm:col-span-8 p-6 flex flex-col justify-center">
                <span className="bauhaus-label text-label text-red mb-1">
                  PI RPC WORKBENCH · 1923
                </span>
                <h1 className="bauhaus-heading text-h1 text-jet mb-2">READY FOR INSTRUCTIONS</h1>
                <p className="text-body text-ink-soft">
                  Connected to <span className="font-mono text-mono font-bold text-jet">{cwd}</span>. Send a
                  prompt below or attach files to inspect code, apply diffs, and run commands.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y-2 sm:divide-y-0 sm:divide-x-2 divide-line-strong bg-surface text-label font-mono">
              <div className="p-3">
                <div className="bauhaus-label text-label text-ink-soft mb-0.5">SEND PROMPT</div>
                <div className="text-jet font-medium">⌘↩</div>
              </div>
              <div className="p-3">
                <div className="bauhaus-label text-label text-ink-soft mb-0.5">ABORT RUN</div>
                <div className="text-jet font-medium">⌘. / ESC</div>
              </div>
              <div className="p-3">
                <div className="bauhaus-label text-label text-ink-soft mb-0.5">NEW SESSION</div>
                <div className="text-jet font-medium">⌘N</div>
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

      {/* Floating Bauhaus "↓ LATEST" button when auto-scroll is paused */}
      {autoScrollPaused && (
        <button
          type="button"
          onClick={scrollToLatest}
          className="absolute right-6 bottom-4 px-3.5 py-2 bg-yellow text-jet border-2 border-line-strong bauhaus-label text-label hover:bg-jet hover:text-accent-ink bauhaus-interactive z-20"
        >
          ↓ LATEST
        </button>
      )}
    </div>
  );
}
