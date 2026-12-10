import type { ChatMessage } from "../../store/usePiStore";
import { formatTimestamp } from "../../utils/pathFormat";

interface UserMessageBlockProps {
  message: ChatMessage;
}

export function UserMessageBlock({ message }: UserMessageBlockProps) {
  const fullText = message.blocks
    .filter((b) => b.type === "text" && b.text)
    .map((b) => b.text)
    .join("\n");

  return (
    <article className="border-2 border-line-strong bg-elevated flex items-stretch">
      {/* Thick left solid Bauhaus primary bar */}
      <div className="w-2.5 bg-blue border-r-2 border-line-strong shrink-0" aria-hidden="true" />
      <div className="flex-1 min-w-0 p-3.5">
        <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-line">
          <span className="bauhaus-label text-label bg-jet text-accent-ink px-1.5 py-0.5">
            USER PROMPT
          </span>
          <span className="font-mono text-label text-ink-muted">
            {formatTimestamp(message.timestamp)}
          </span>
        </div>

        <div className="text-body text-jet whitespace-pre-wrap break-words font-medium">
          {fullText}
        </div>

        {message.images && message.images.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {message.images.map((img, i) => (
              <span
                key={i}
                className="px-2 py-0.5 border border-line bg-surface font-mono text-label text-ink-soft"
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
