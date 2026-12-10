import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { isTauriRuntime } from "../../pi/transport";
import { usePiStore } from "../../store/usePiStore";
import { isImageFilePath } from "../../utils/pathFormat";

export function PromptInput() {
  const isStreaming = usePiStore((s) => s.isStreaming);
  const connectionStatus = usePiStore((s) => s.connectionStatus);
  const cwd = usePiStore((s) => s.cwd);
  const sendPrompt = usePiStore((s) => s.sendPrompt);
  const abort = usePiStore((s) => s.abort);

  const [text, setText] = useState("");
  const [attachedPaths, setAttachedPaths] = useState<string[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const disabledInput =
    connectionStatus === "not_found" ||
    connectionStatus === "exited" ||
    connectionStatus === "connecting";

  // Auto-grow up to 12 lines (~264px at 22px line-height)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const maxHeight = 12 * 22 + 20;
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
  }, [text]);

  const handleSubmit = async () => {
    if (isStreaming || disabledInput) return;
    if (!text.trim() && attachedPaths.length === 0) return;
    const promptToSend = text;
    const filesToSend = [...attachedPaths];
    setText("");
    setAttachedPaths([]);
    await sendPrompt(promptToSend, filesToSend);
  };

  const handleAttachFiles = async () => {
    if (isTauriRuntime()) {
      try {
        const selected = await openDialog({
          directory: false,
          multiple: true,
          defaultPath: cwd,
          title: "Attach Files or Images",
        });
        if (typeof selected === "string") {
          setAttachedPaths((prev) => (prev.includes(selected) ? prev : [...prev, selected]));
        } else if (Array.isArray(selected)) {
          setAttachedPaths((prev) => {
            const next = [...prev];
            for (const p of selected) {
              if (typeof p === "string" && !next.includes(p)) next.push(p);
            }
            return next;
          });
        }
      } catch {
        // User cancelled
      }
      return;
    }

    const entered = window.prompt(
      "Enter file path to attach (Mock / Browser mode):",
      `${cwd}/src/App.tsx`
    );
    if (entered && entered.trim()) {
      const cleaned = entered.trim();
      setAttachedPaths((prev) => (prev.includes(cleaned) ? prev : [...prev, cleaned]));
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // ⌘↩ to send
    if (e.metaKey && e.key === "Enter") {
      e.preventDefault();
      void handleSubmit();
    }
  };

  return (
    <section aria-label="Prompt composer" className="shrink-0 border-t-2 border-line-strong bg-paper">
      {/* Attached File Chips Row */}
      {attachedPaths.length > 0 && (
        <div className="px-4 py-2 border-b border-line bg-surface flex flex-wrap gap-2 items-center">
          <span className="bauhaus-label text-label text-ink-soft mr-1">ATTACHED</span>
          {attachedPaths.map((p) => (
            <span
              key={p}
              className="inline-flex items-center border border-line bg-elevated font-mono text-caption"
            >
              <span className="px-1.5 py-0.5 bg-jet text-accent-ink bauhaus-label text-label">
                {isImageFilePath(p) ? "IMG" : "FILE"}
              </span>
              <span className="px-2 py-0.5 max-w-[260px] truncate" title={p}>
                {p}
              </span>
              <button
                type="button"
                aria-label={`Remove attachment ${p}`}
                onClick={() => setAttachedPaths((prev) => prev.filter((item) => item !== p))}
                className="px-1.5 py-0.5 border-l border-line hover:bg-red hover:text-accent-ink bauhaus-interactive font-bold"
                title="Remove attachment"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Main Input Grid */}
      <div className="flex items-stretch">
        {/* Left Attach Button Column */}
        <button
          type="button"
          onClick={() => void handleAttachFiles()}
          disabled={disabledInput}
          title="Attach files (images sent via prompt.images; code paths appended to prompt.message)"
          className="px-3 sm:px-3.5 border-r-2 border-line-strong bg-paper text-jet bauhaus-label text-label enabled:hover:bg-jet enabled:hover:text-accent-ink disabled:bg-surface disabled:text-ink-muted disabled:cursor-not-allowed bauhaus-interactive shrink-0 flex flex-col items-center justify-center gap-0.5"
        >
          <span className="text-h3 leading-none" aria-hidden="true">+</span>
          <span>FILE</span>
        </button>

        {/* Auto-growing Prompt Textarea */}
        <div className="flex-1 min-w-0 bg-elevated">
          <label htmlFor="prompt-textarea" className="sr-only">
            Prompt for Pi coding agent
          </label>
          <textarea
            id="prompt-textarea"
            ref={textareaRef}
            rows={2}
            value={text}
            disabled={disabledInput}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Write a prompt for Pi… (⌘↩ to send, ⌘. or Esc to abort, paste code freely)"
            className="w-full block resize-none bg-elevated text-jet placeholder:text-ink-muted disabled:bg-surface disabled:text-ink-muted px-4 py-2.5 text-body font-sans leading-[22px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue overflow-y-auto"
          />
        </div>

        {/* Action Buttons Column: SEND (blue) & ABORT (red) */}
        <div className="border-l-2 border-line-strong flex items-stretch shrink-0">
          <button
            type="button"
            disabled={isStreaming || disabledInput || (!text.trim() && attachedPaths.length === 0)}
            onClick={() => void handleSubmit()}
            title="Send prompt (⌘↩)"
            className={`w-20 sm:w-24 px-2 sm:px-3 bauhaus-label text-caption border-r-2 border-line-strong bauhaus-interactive flex flex-col items-center justify-center ${
              isStreaming || disabledInput || (!text.trim() && attachedPaths.length === 0)
                ? "bg-surface text-ink-muted cursor-not-allowed"
                : "bg-blue text-accent-ink hover:bg-jet hover:text-accent-ink"
            }`}
          >
            <span>SEND</span>
            <span className="font-mono text-label font-normal">⌘↩</span>
          </button>

          <button
            type="button"
            disabled={!isStreaming}
            onClick={() => void abort()}
            title="Abort active run (⌘. or Esc)"
            className={`w-20 sm:w-24 px-2 sm:px-3 bauhaus-label text-caption bauhaus-interactive flex flex-col items-center justify-center ${
              isStreaming
                ? "bg-red text-accent-ink hover:bg-jet hover:text-accent-ink"
                : "bg-surface text-ink-muted cursor-not-allowed"
            }`}
          >
            <span>ABORT</span>
            <span className="font-mono text-label font-normal">⌘. / ESC</span>
          </button>
        </div>
      </div>
    </section>
  );
}
