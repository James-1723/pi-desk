import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { isTauriRuntime } from "../../pi/transport";
import { useExplorerStore } from "../../store/useExplorerStore";
import { usePiStore } from "../../store/usePiStore";
import { useTheme } from "../../styles/theme";
import { isImageFilePath } from "../../utils/pathFormat";

export function PromptInput() {
  const { isVogue, isSynthwave } = useTheme();
  const isStreaming = usePiStore((s) => s.isStreaming);
  const connectionStatus = usePiStore((s) => s.connectionStatus);
  const cwd = usePiStore((s) => s.cwd);
  const sendPrompt = usePiStore((s) => s.sendPrompt);
  const abort = usePiStore((s) => s.abort);
  const pendingAttachCount = useExplorerStore((s) => s.pendingAttachPaths.length);
  const consumePendingAttachPaths = useExplorerStore((s) => s.consumePendingAttachPaths);

  const [text, setText] = useState("");
  const [attachedPaths, setAttachedPaths] = useState<string[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const disabledInput =
    connectionStatus === "not_found" ||
    connectionStatus === "exited" ||
    connectionStatus === "connecting";

  // Consume paths attached from Explorer context menu or file preview pane
  useEffect(() => {
    if (pendingAttachCount === 0) return;
    const incoming = consumePendingAttachPaths();
    if (incoming.length === 0) return;
    setAttachedPaths((prev) => {
      const next = [...prev];
      for (const p of incoming) {
        if (!next.includes(p)) next.push(p);
      }
      return next;
    });
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }, [pendingAttachCount, consumePendingAttachPaths]);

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

  // =========================================================================
  // Synthwave 1984 Outrun Prompt Composer
  // - Focused input container gets 8px cyan glow (.theme-focus-glow)
  // - Primary SEND button gets 8px pink glow (.theme-glow)
  // - Textarea strictly uses ink (#F2E9FF) and cyan caret (--caret)
  // =========================================================================
  if (isSynthwave) {
    const sendDisabled =
      isStreaming || disabledInput || (!text.trim() && attachedPaths.length === 0);

    return (
      <section
        aria-label="Prompt composer"
        className="shrink-0 border-t border-rule-strong bg-surface-raised"
      >
        {attachedPaths.length > 0 && (
          <div className="px-6 sm:px-10 py-2 border-b border-rule bg-surface">
            <div className="max-w-3xl mx-auto flex flex-wrap gap-2 items-center">
              <span className="theme-label text-ink-muted mr-1">ATTACHED</span>
              {attachedPaths.map((p) => (
                <span
                  key={p}
                  className="inline-flex items-center rounded-control border border-rule-strong bg-surface-raised font-mono text-caption"
                >
                  <span className="px-2 py-0.5 border-r border-rule theme-label text-status-success">
                    {isImageFilePath(p) ? "IMG" : "FILE"}
                  </span>
                  <span className="px-2.5 py-0.5 max-w-[260px] truncate text-ink" title={p}>
                    {p}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove attachment ${p}`}
                    onClick={() => setAttachedPaths((prev) => prev.filter((item) => item !== p))}
                    className="px-2 py-0.5 border-l border-rule text-ink-muted hover:text-status-error theme-interactive"
                    title="Remove attachment"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="px-6 sm:px-10 py-3.5">
          <div className="max-w-3xl mx-auto flex items-end gap-3">
            <button
              type="button"
              onClick={() => void handleAttachFiles()}
              disabled={disabledInput}
              title="Attach files (images sent via prompt.images; code paths appended to prompt.message)"
              className="h-9 px-3 rounded-control border border-rule-strong bg-surface text-ink theme-label enabled:hover:border-status-success enabled:hover:text-status-success disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed theme-interactive shrink-0"
            >
              + FILE
            </button>

            <div className="flex-1 min-w-0 rounded-control border border-rule-strong bg-surface focus-within:border-status-success theme-focus-glow theme-interactive">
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
                placeholder="Write a prompt for Pi… (⌘↩ to send, ⌘. or Esc to abort)"
                className="w-full block resize-none bg-transparent text-ink placeholder:text-ink-muted disabled:text-ink-muted px-3.5 py-2 text-body font-ui leading-[22px] focus-visible:outline-none overflow-y-auto"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={sendDisabled}
                onClick={() => void handleSubmit()}
                title="Send prompt (⌘↩)"
                className={`h-9 px-4 rounded-control border theme-label theme-interactive flex items-center gap-2 ${
                  sendDisabled
                    ? "border-rule bg-surface-subtle text-ink-muted cursor-not-allowed"
                    : "border-accent bg-surface text-ink hover:bg-accent hover:text-accent-ink theme-glow"
                }`}
              >
                <span>SEND</span>
                <span className="font-mono text-label tracking-normal opacity-80">⌘↩</span>
              </button>

              <button
                type="button"
                disabled={!isStreaming}
                onClick={() => void abort()}
                title="Abort active run (⌘. or Esc)"
                className={`h-9 px-3 rounded-control border theme-label theme-interactive ${
                  isStreaming
                    ? "border-status-error bg-surface text-status-error hover:bg-status-error hover:text-status-error-ink theme-glow"
                    : "border-rule bg-surface text-ink-muted cursor-not-allowed"
                }`}
              >
                ABORT
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // =========================================================================
  // Vogue Editorial Prompt Composer (1px hairline, generous whitespace)
  // =========================================================================
  if (isVogue) {
    const sendDisabled =
      isStreaming || disabledInput || (!text.trim() && attachedPaths.length === 0);

    return (
      <section aria-label="Prompt composer" className="shrink-0 border-t border-rule bg-surface">
        {/* Attached File Chips Row */}
        {attachedPaths.length > 0 && (
          <div className="px-6 sm:px-12 py-2.5 border-b border-rule bg-surface-subtle">
            <div className="max-w-3xl mx-auto flex flex-wrap gap-2 items-center">
              <span className="theme-label text-ink-muted mr-1">ATTACHED</span>
              {attachedPaths.map((p) => (
                <span
                  key={p}
                  className="inline-flex items-center border border-rule bg-surface font-mono text-caption"
                >
                  <span className="px-2 py-0.5 border-r border-rule theme-label text-ink-muted">
                    {isImageFilePath(p) ? "IMG" : "FILE"}
                  </span>
                  <span className="px-2.5 py-0.5 max-w-[260px] truncate text-ink" title={p}>
                    {p}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove attachment ${p}`}
                    onClick={() => setAttachedPaths((prev) => prev.filter((item) => item !== p))}
                    className="px-2 py-0.5 border-l border-rule text-ink-muted hover:text-status-error theme-interactive"
                    title="Remove attachment"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="px-6 sm:px-12 py-4">
          <div className="max-w-3xl mx-auto flex items-end gap-4">
            <button
              type="button"
              onClick={() => void handleAttachFiles()}
              disabled={disabledInput}
              title="Attach files (images sent via prompt.images; code paths appended to prompt.message)"
              className="h-9 px-3 border border-rule-strong bg-surface text-ink theme-label enabled:hover:border-ink enabled:hover:bg-ink enabled:hover:text-accent-ink disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed theme-interactive shrink-0"
            >
              + FILE
            </button>

            <div className="flex-1 min-w-0 border-b border-rule-strong focus-within:border-ink theme-interactive">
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
                placeholder="Write a prompt for Pi… (⌘↩ to send, ⌘. or Esc to abort)"
                className="w-full block resize-none bg-surface text-ink placeholder:text-ink-muted disabled:text-ink-muted py-1.5 text-body font-ui leading-[22px] focus-visible:outline-none overflow-y-auto"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={sendDisabled}
                onClick={() => void handleSubmit()}
                title="Send prompt (⌘↩)"
                className={`h-9 px-4 border theme-label theme-interactive flex items-center gap-2 ${
                  sendDisabled
                    ? "border-rule bg-surface-subtle text-ink-muted cursor-not-allowed"
                    : "border-ink bg-ink text-accent-ink hover:bg-accent hover:border-accent"
                }`}
              >
                <span>SEND</span>
                <span className="font-mono text-label tracking-normal opacity-80">⌘↩</span>
              </button>

              <button
                type="button"
                disabled={!isStreaming}
                onClick={() => void abort()}
                title="Abort active run (⌘. or Esc)"
                className={`h-9 px-3 border theme-label theme-interactive ${
                  isStreaming
                    ? "border-status-error bg-surface text-status-error hover:bg-status-error hover:text-status-error-ink"
                    : "border-rule bg-surface text-ink-muted cursor-not-allowed"
                }`}
              >
                ABORT
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // =========================================================================
  // Bauhaus 1923 Prompt Composer (Preserved via Semantic Tokens)
  // =========================================================================
  return (
    <section aria-label="Prompt composer" className="shrink-0 border-t-2 border-rule-strong bg-surface">
      {attachedPaths.length > 0 && (
        <div className="px-4 py-2 border-b border-rule bg-surface-subtle flex flex-wrap gap-2 items-center">
          <span className="theme-label text-ink-soft mr-1">ATTACHED</span>
          {attachedPaths.map((p) => (
            <span
              key={p}
              className="inline-flex items-center border border-rule bg-surface-elevated font-mono text-caption"
            >
              <span className="px-1.5 py-0.5 bg-ink text-accent-ink theme-label">
                {isImageFilePath(p) ? "IMG" : "FILE"}
              </span>
              <span className="px-2 py-0.5 max-w-[260px] truncate" title={p}>
                {p}
              </span>
              <button
                type="button"
                aria-label={`Remove attachment ${p}`}
                onClick={() => setAttachedPaths((prev) => prev.filter((item) => item !== p))}
                className="px-1.5 py-0.5 border-l border-rule hover:bg-status-error hover:text-status-error-ink theme-interactive font-bold"
                title="Remove attachment"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="flex items-stretch">
        <button
          type="button"
          onClick={() => void handleAttachFiles()}
          disabled={disabledInput}
          title="Attach files (images sent via prompt.images; code paths appended to prompt.message)"
          className="px-3 sm:px-3.5 border-r-2 border-rule-strong bg-surface text-ink theme-label enabled:hover:bg-ink enabled:hover:text-accent-ink disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed theme-interactive shrink-0 flex flex-col items-center justify-center gap-0.5"
        >
          <span className="text-h3 leading-none" aria-hidden="true">
            +
          </span>
          <span>FILE</span>
        </button>

        <div className="flex-1 min-w-0 bg-surface-elevated">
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
            className="w-full block resize-none bg-surface-elevated text-ink placeholder:text-ink-muted disabled:bg-surface-subtle disabled:text-ink-muted px-4 py-2.5 text-body font-ui leading-[22px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent overflow-y-auto"
          />
        </div>

        <div className="border-l-2 border-rule-strong flex items-stretch shrink-0">
          <button
            type="button"
            disabled={isStreaming || disabledInput || (!text.trim() && attachedPaths.length === 0)}
            onClick={() => void handleSubmit()}
            title="Send prompt (⌘↩)"
            className={`w-20 sm:w-24 px-2 sm:px-3 theme-label text-caption border-r-2 border-rule-strong theme-interactive flex flex-col items-center justify-center ${
              isStreaming || disabledInput || (!text.trim() && attachedPaths.length === 0)
                ? "bg-surface-subtle text-ink-muted cursor-not-allowed"
                : "bg-accent text-accent-ink hover:bg-ink hover:text-accent-ink"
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
            className={`w-20 sm:w-24 px-2 sm:px-3 theme-label text-caption theme-interactive flex flex-col items-center justify-center ${
              isStreaming
                ? "bg-status-error text-status-error-ink hover:bg-ink hover:text-accent-ink"
                : "bg-surface-subtle text-ink-muted cursor-not-allowed"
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
