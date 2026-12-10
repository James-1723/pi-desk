import type { ChatMessage } from "../../store/usePiStore";
import { useTheme } from "../../styles/theme";
import { formatTimestamp } from "../../utils/pathFormat";

interface UserMessageBlockProps {
  message: ChatMessage;
}

export function UserMessageBlock({ message }: UserMessageBlockProps) {
  const { isVogue, isSynthwave } = useTheme();
  const fullText = message.blocks
    .filter((b) => b.type === "text" && b.text)
    .map((b) => b.text)
    .join("\n");

  if (isSynthwave) {
    return (
      <article className="rounded-control border border-rule-strong border-l-2 border-l-accent bg-surface-raised p-4">
        <div className="flex items-baseline justify-between gap-4 mb-2.5 pb-2 border-b border-rule">
          <span className="theme-heading text-[11px] text-accent">USER PROMPT</span>
          <span className="font-mono text-label text-ink-muted">
            {formatTimestamp(message.timestamp)}
          </span>
        </div>

        <div className="text-body text-ink whitespace-pre-wrap break-words leading-relaxed">
          {fullText}
        </div>

        {message.images && message.images.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {message.images.map((img, i) => (
              <span
                key={i}
                className="px-2 py-0.5 rounded-control border border-rule bg-surface font-mono text-label text-ink-soft"
              >
                IMAGE · {img.mimeType}
              </span>
            ))}
          </div>
        )}
      </article>
    );
  }

  if (isVogue) {
    return (
      <article className="py-7 first:pt-2">
        <div className="flex items-baseline justify-between gap-4 mb-3">
          <span className="theme-label text-ink-muted">USER PROMPT</span>
          <span className="font-mono text-label text-ink-muted">
            {formatTimestamp(message.timestamp)}
          </span>
        </div>

        <div className="text-body text-ink whitespace-pre-wrap break-words font-medium leading-relaxed">
          {fullText}
        </div>

        {message.images && message.images.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {message.images.map((img, i) => (
              <span
                key={i}
                className="px-2 py-0.5 border border-rule bg-surface-subtle font-mono text-label text-ink-soft"
              >
                IMAGE · {img.mimeType}
              </span>
            ))}
          </div>
        )}
      </article>
    );
  }

  return (
    <article className="border-2 border-rule-strong bg-surface-elevated flex items-stretch">
      <div className="w-2.5 bg-accent border-r-2 border-rule-strong shrink-0" aria-hidden="true" />
      <div className="flex-1 min-w-0 p-3.5">
        <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-rule">
          <span className="theme-label bg-ink text-accent-ink px-1.5 py-0.5">
            USER PROMPT
          </span>
          <span className="font-mono text-label text-ink-muted">
            {formatTimestamp(message.timestamp)}
          </span>
        </div>

        <div className="text-body text-ink whitespace-pre-wrap break-words font-medium">
          {fullText}
        </div>

        {message.images && message.images.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {message.images.map((img, i) => (
              <span
                key={i}
                className="px-2 py-0.5 border border-rule bg-surface-subtle font-mono text-label text-ink-soft"
              >
                IMAGE [{img.mimeType}]
              </span>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}
