import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FileTreeNode } from "../../explorer/mockWorkspace";
import { useTheme } from "../../styles/theme";

export interface ExplorerContextMenuState {
  node: FileTreeNode;
  x: number;
  y: number;
}

interface ExplorerContextMenuProps {
  menu: ExplorerContextMenuState;
  isExpanded: boolean;
  onClose: () => void;
  onOpenPreview: (node: FileTreeNode) => void;
  onToggleExpand: (node: FileTreeNode) => void;
  onAttachToPrompt: (node: FileTreeNode) => void;
  onCopyRelativePath: (node: FileTreeNode) => void;
  onCopyFullPath: (node: FileTreeNode) => void;
  onRevealInFinder: (node: FileTreeNode) => void;
}

export function ExplorerContextMenu({
  menu,
  isExpanded,
  onClose,
  onOpenPreview,
  onToggleExpand,
  onAttachToPrompt,
  onCopyRelativePath,
  onCopyFullPath,
  onRevealInFinder,
}: ExplorerContextMenuProps) {
  const { isVogue, isSynthwave } = useTheme();
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const left = Math.max(pad, Math.min(menu.x, window.innerWidth - rect.width - pad));
    const top = Math.max(pad, Math.min(menu.y, window.innerHeight - rect.height - pad));
    setPos({ left, top });
  }, [menu.x, menu.y]);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    const onScroll = () => onClose();

    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", onClose);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  const containerClass = isSynthwave
    ? "bg-surface-raised border border-rule-strong rounded-control py-1"
    : isVogue
      ? "bg-surface border border-rule-strong py-1"
      : "bg-surface-elevated border-2 border-rule-strong py-0.5";

  const itemClass = isSynthwave
    ? "w-full text-left px-3 py-1.5 text-caption font-ui text-ink hover:bg-surface-subtle hover:text-status-success theme-interactive flex items-center justify-between gap-4"
    : isVogue
      ? "w-full text-left px-3.5 py-1.5 text-caption font-ui text-ink hover:bg-surface-subtle hover:text-accent theme-interactive flex items-center justify-between gap-4"
      : "w-full text-left px-3 py-1.5 text-caption font-ui font-medium text-ink hover:bg-ink hover:text-accent-ink theme-interactive flex items-center justify-between gap-4";

  const dividerClass = isSynthwave
    ? "my-1 border-t border-rule"
    : isVogue
      ? "my-1 border-t border-rule"
      : "my-0.5 border-t border-rule-strong";

  const run = (fn: () => void) => {
    fn();
    onClose();
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={`Actions for ${menu.node.name}`}
      style={{ left: pos.left, top: pos.top }}
      className={`fixed z-50 min-w-[200px] select-none ${containerClass}`}
    >
      <div className="px-3 py-1 border-b border-rule mb-1 font-mono text-label text-ink-muted truncate max-w-[240px]">
        {menu.node.name}
      </div>

      {menu.node.isDir ? (
        <button
          type="button"
          role="menuitem"
          onClick={() => run(() => onToggleExpand(menu.node))}
          className={itemClass}
        >
          <span>{isExpanded ? "Collapse Folder" : "Expand Folder"}</span>
        </button>
      ) : (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => run(() => onOpenPreview(menu.node))}
            className={itemClass}
          >
            <span>Open Preview</span>
            <span className="font-mono text-label opacity-70">READ</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => run(() => onAttachToPrompt(menu.node))}
            className={itemClass}
          >
            <span>Attach to Prompt</span>
            <span className="font-mono text-label opacity-70">+FILE</span>
          </button>
        </>
      )}

      <div className={dividerClass} role="separator" />

      <button
        type="button"
        role="menuitem"
        onClick={() => run(() => onCopyRelativePath(menu.node))}
        className={itemClass}
      >
        <span>Copy Relative Path</span>
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => run(() => onCopyFullPath(menu.node))}
        className={itemClass}
      >
        <span>Copy Full Path</span>
      </button>

      <div className={dividerClass} role="separator" />

      <button
        type="button"
        role="menuitem"
        onClick={() => run(() => onRevealInFinder(menu.node))}
        className={itemClass}
      >
        <span>Reveal in Finder</span>
      </button>
    </div>
  );
}
