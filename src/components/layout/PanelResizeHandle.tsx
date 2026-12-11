import { Separator } from "react-resizable-panels";

interface PanelResizeHandleProps {
  /** Matches parent Group orientation ("horizontal" = vertical divider bar; "vertical" = horizontal divider bar). */
  orientation: "horizontal" | "vertical";
  id?: string;
  ariaLabel?: string;
}

export function PanelResizeHandle({
  orientation,
  id,
  ariaLabel,
}: PanelResizeHandleProps) {
  return (
    <Separator
      id={id}
      aria-label={ariaLabel}
      data-orientation={orientation}
      className="workspace-splitter focus-visible:outline-none"
    />
  );
}
