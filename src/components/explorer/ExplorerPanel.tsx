import { useMemo, useState } from "react";
import type { FileTreeNode, GitFileStatus } from "../../explorer/mockWorkspace";
import { useExplorerStore } from "../../store/useExplorerStore";
import { usePiStore } from "../../store/usePiStore";
import { useTheme } from "../../styles/theme";
import { formatLastTwoSegments } from "../../utils/pathFormat";
import {
  ExplorerContextMenu,
  type ExplorerContextMenuState,
} from "./ExplorerContextMenu";

const GIT_STATUS_LABELS: Record<GitFileStatus, string> = {
  M: "Modified",
  A: "Added",
  D: "Deleted",
  R: "Renamed",
  U: "Untracked",
  C: "Conflict",
};

function getGitStatusColorClass(status: GitFileStatus, isVogue: boolean): string {
  switch (status) {
    case "M":
      return isVogue ? "text-ink" : "text-status-running";
    case "A":
    case "U":
      return isVogue ? "text-ink-soft" : "text-status-success";
    case "D":
    case "C":
      return "text-status-error";
    case "R":
      return "text-accent";
  }
}

function FolderGlyph({ open }: { open: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true" className="shrink-0">
      {open ? (
        <path
          d="M1.5 3.25H5.5L6.75 4.75H12.5V6H2.75L1.5 11.25V3.25ZM2.75 6H12.75L11.5 11.25H1.5L2.75 6Z"
          stroke="currentColor"
          strokeWidth="1.15"
          strokeLinejoin="miter"
        />
      ) : (
        <path
          d="M1.75 3.25H5.5L6.75 4.75H12.25V11H1.75V3.25Z"
          stroke="currentColor"
          strokeWidth="1.15"
          strokeLinejoin="miter"
        />
      )}
    </svg>
  );
}

function FileGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true" className="shrink-0">
      <path
        d="M3 1.75H8.5L11 4.25V12.25H3V1.75Z"
        stroke="currentColor"
        strokeWidth="1.15"
        strokeLinejoin="miter"
      />
      <path d="M8.25 1.75V4.5H11" stroke="currentColor" strokeWidth="1.15" />
    </svg>
  );
}

function filterTree(nodes: FileTreeNode[], query: string): FileTreeNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;

  const matched: FileTreeNode[] = [];
  for (const node of nodes) {
    const selfMatches =
      node.name.toLowerCase().includes(q) || node.relativePath.toLowerCase().includes(q);
    if (node.isDir) {
      const children = filterTree(node.children ?? [], q);
      if (selfMatches || children.length > 0) {
        matched.push({
          ...node,
          children: selfMatches && children.length === 0 ? node.children : children,
        });
      }
    } else if (selfMatches) {
      matched.push(node);
    }
  }
  return matched;
}

function countFiles(nodes: FileTreeNode[]): number {
  let total = 0;
  for (const n of nodes) {
    if (n.isDir) {
      total += countFiles(n.children ?? []);
    } else {
      total += 1;
    }
  }
  return total;
}

export function ExplorerPanel() {
  const { isVogue, isSynthwave } = useTheme();
  const cwd = usePiStore((s) => s.cwd);

  const nodes = useExplorerStore((s) => s.nodes);
  const gitStatus = useExplorerStore((s) => s.gitStatus);
  const expandedPaths = useExplorerStore((s) => s.expandedPaths);
  const selectedPath = useExplorerStore((s) => s.selectedPath);
  const activeCenterTab = useExplorerStore((s) => s.activeCenterTab);
  const filterQuery = useExplorerStore((s) => s.filterQuery);
  const showHidden = useExplorerStore((s) => s.showHidden);
  const loading = useExplorerStore((s) => s.loading);
  const error = useExplorerStore((s) => s.error);
  const feedbackMessage = useExplorerStore((s) => s.feedbackMessage);

  const refresh = useExplorerStore((s) => s.refresh);
  const toggleShowHidden = useExplorerStore((s) => s.toggleShowHidden);
  const setFilterQuery = useExplorerStore((s) => s.setFilterQuery);
  const toggleExpanded = useExplorerStore((s) => s.toggleExpanded);
  const collapseAll = useExplorerStore((s) => s.collapseAll);
  const openFile = useExplorerStore((s) => s.openFile);
  const attachToPrompt = useExplorerStore((s) => s.attachToPrompt);
  const revealInFinder = useExplorerStore((s) => s.revealInFinder);
  const showFeedback = useExplorerStore((s) => s.showFeedback);

  const [contextMenu, setContextMenu] = useState<ExplorerContextMenuState | null>(null);

  const filteredNodes = useMemo(() => filterTree(nodes, filterQuery), [nodes, filterQuery]);
  const isFiltering = filterQuery.trim().length > 0;

  // Map directory relative paths -> whether any descendant has a git change
  const dirtyDirs = useMemo(() => {
    const dirs = new Set<string>();
    for (const relPath of Object.keys(gitStatus)) {
      const parts = relPath.split("/");
      for (let i = 1; i < parts.length; i += 1) {
        dirs.add(parts.slice(0, i).join("/"));
      }
    }
    return dirs;
  }, [gitStatus]);

  const totalFiles = useMemo(() => countFiles(nodes), [nodes]);
  const gitChangeCount = Object.keys(gitStatus).length;

  const copyText = (value: string, label: string) => {
    void navigator.clipboard?.writeText(value).catch(() => {});
    showFeedback(label);
  };

  const renderNodes = (list: FileTreeNode[], depth: number): React.ReactNode => {
    return list.map((node) => {
      const isExpanded = isFiltering ? true : Boolean(expandedPaths[node.path]);
      const status = node.isDir ? undefined : gitStatus[node.relativePath];
      const hasDirtyDescendant = node.isDir && dirtyDirs.has(node.relativePath);
      const isSelected =
        activeCenterTab !== "chat" ? activeCenterTab === node.path : selectedPath === node.path;

      const rowClass = isSynthwave
        ? isSelected
          ? "bg-surface text-status-success"
          : "text-ink hover:bg-surface-subtle"
        : isVogue
          ? isSelected
            ? "bg-surface-subtle text-ink"
            : "text-ink-soft hover:bg-surface-subtle hover:text-ink"
          : isSelected
            ? "bg-ink text-accent-ink"
            : "text-ink hover:bg-surface-elevated";

      return (
        <div key={node.path} role="treeitem" aria-expanded={node.isDir ? isExpanded : undefined}>
          <button
            type="button"
            onClick={() => {
              if (node.isDir) {
                toggleExpanded(node.path);
              } else {
                void openFile(node);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu({ node, x: e.clientX, y: e.clientY });
            }}
            style={{ paddingLeft: `${10 + depth * 12}px` }}
            title={node.relativePath}
            className={`group w-full pr-2.5 py-1 flex items-center justify-between gap-1.5 text-left theme-interactive ${rowClass}`}
          >
            <span className="flex items-center gap-1.5 min-w-0 flex-1">
              {node.isDir ? (
                <>
                  <span
                    aria-hidden="true"
                    className="w-3 text-[10px] leading-none text-center opacity-70 shrink-0"
                  >
                    {isExpanded ? "▾" : "▸"}
                  </span>
                  <FolderGlyph open={isExpanded} />
                </>
              ) : (
                <>
                  <span className="w-3 shrink-0" aria-hidden="true" />
                  <FileGlyph />
                </>
              )}
              <span className="font-mono text-caption truncate">{node.name}</span>
            </span>

            {status ? (
              <span
                title={`Git: ${GIT_STATUS_LABELS[status]}`}
                className={`font-mono text-label font-semibold shrink-0 ${
                  !isVogue && !isSynthwave && isSelected
                    ? "text-accent-ink"
                    : getGitStatusColorClass(status, isVogue)
                }`}
              >
                {status}
              </span>
            ) : hasDirtyDescendant ? (
              <span
                aria-label="Contains git changes"
                title="Contains git changes"
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  !isVogue && !isSynthwave && isSelected
                    ? "bg-accent-ink"
                    : isVogue
                      ? "bg-accent"
                      : "bg-status-running"
                }`}
              />
            ) : null}
          </button>

          {node.isDir && isExpanded && node.children && node.children.length > 0 && (
            <div role="group">{renderNodes(node.children, depth + 1)}</div>
          )}
        </div>
      );
    });
  };

  const containerClass = isSynthwave
    ? "bg-surface-raised"
    : isVogue
      ? "bg-surface"
      : "bg-surface-subtle";

  const headerClass = isSynthwave
    ? "px-4 pt-4 pb-3 border-b border-rule bg-surface"
    : isVogue
      ? "px-5 pt-5 pb-3.5 border-b border-rule bg-surface"
      : "px-3 py-2.5 border-b-2 border-rule-strong bg-surface";

  const iconBtnClass = isSynthwave
    ? "h-6 px-1.5 rounded-control border border-rule bg-surface-raised text-ink-muted hover:border-status-success hover:text-status-success font-mono text-label theme-interactive"
    : isVogue
      ? "h-6 px-1.5 border border-rule bg-surface text-ink-muted hover:border-ink hover:text-ink font-mono text-label theme-interactive"
      : "h-6 px-1.5 border border-rule bg-surface-elevated text-ink hover:bg-ink hover:text-accent-ink font-mono text-label theme-interactive";

  const activeIconBtnClass = isSynthwave
    ? "h-6 px-1.5 rounded-control border border-status-success bg-surface-raised text-status-success font-mono text-label theme-interactive"
    : isVogue
      ? "h-6 px-1.5 border border-ink bg-ink text-accent-ink font-mono text-label theme-interactive"
      : "h-6 px-1.5 border border-rule bg-ink text-accent-ink font-mono text-label theme-interactive";

  const inputWrapClass = isSynthwave
    ? "flex items-center rounded-control border border-rule-strong bg-surface-raised focus-within:border-status-success theme-focus-glow theme-interactive"
    : isVogue
      ? "flex items-center border-b border-rule-strong focus-within:border-ink theme-interactive"
      : "flex items-center border-2 border-rule-strong bg-surface-elevated";

  return (
    <aside
      aria-label="Workspace explorer"
      className={`w-full h-full flex flex-col overflow-hidden select-none ${containerClass}`}
    >
      {/* Header */}
      <div className={`shrink-0 flex flex-col gap-2.5 ${headerClass}`}>
        <div className="flex items-center justify-between gap-2">
          <span
            className={
              isSynthwave
                ? "theme-heading text-[11px] text-ink-muted"
                : "theme-label text-ink-muted"
            }
          >
            EXPLORER
          </span>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void toggleShowHidden()}
              aria-pressed={showHidden}
              aria-label="Toggle hidden files"
              title={showHidden ? "Hide dotfiles" : "Show dotfiles"}
              className={showHidden ? activeIconBtnClass : iconBtnClass}
            >
              .*
            </button>
            <button
              type="button"
              onClick={collapseAll}
              aria-label="Collapse all folders"
              title="Collapse all folders"
              className={iconBtnClass}
            >
              ⊟
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              aria-label="Refresh explorer"
              title="Refresh file tree & git status"
              className={iconBtnClass}
            >
              ↻
            </button>
          </div>
        </div>

        <div
          className={
            isVogue
              ? "font-display text-[18px] leading-snug text-ink truncate"
              : "font-mono text-caption font-semibold text-ink truncate"
          }
          title={cwd}
        >
          {formatLastTwoSegments(cwd)}
        </div>

        {/* Inline Filter */}
        <div className={inputWrapClass}>
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            aria-label="Filter workspace files"
            placeholder="Filter files…"
            className="flex-1 min-w-0 bg-transparent px-2 py-1 font-mono text-caption text-ink placeholder:text-ink-muted focus-visible:outline-none"
          />
          {filterQuery && (
            <button
              type="button"
              onClick={() => setFilterQuery("")}
              aria-label="Clear filter"
              className="px-2 py-1 text-ink-muted hover:text-ink text-caption"
            >
              ×
            </button>
          )}
        </div>
      </div>

      {/* Tree Body */}
      <div
        role="tree"
        aria-label="Workspace files"
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden py-1.5"
      >
        {error ? (
          <div className="px-4 py-3 font-mono text-caption text-status-error break-words">
            {error}
          </div>
        ) : loading && nodes.length === 0 ? (
          <div className="px-4 py-3 font-mono text-caption text-ink-muted">
            Loading workspace…
          </div>
        ) : filteredNodes.length === 0 ? (
          <div className="px-4 py-3 font-mono text-caption text-ink-muted">
            {isFiltering ? "No matching files." : "Workspace directory is empty."}
          </div>
        ) : (
          renderNodes(filteredNodes, 0)
        )}
      </div>

      {/* Footer Status Strip */}
      <div
        className={`shrink-0 px-4 py-2 flex items-center justify-between gap-2 font-mono text-label ${
          isSynthwave
            ? "border-t border-rule bg-surface text-ink-muted"
            : isVogue
              ? "border-t border-rule bg-surface text-ink-muted"
              : "border-t-2 border-rule-strong bg-surface text-ink-soft"
        }`}
      >
        {feedbackMessage ? (
          <span className={isSynthwave ? "text-status-success truncate" : "text-ink truncate"}>
            {feedbackMessage}
          </span>
        ) : (
          <>
            <span>{totalFiles} files</span>
            <span>
              {gitChangeCount > 0 ? `${gitChangeCount} git` : "clean"}
            </span>
          </>
        )}
      </div>

      {contextMenu && (
        <ExplorerContextMenu
          menu={contextMenu}
          isExpanded={Boolean(expandedPaths[contextMenu.node.path])}
          onClose={() => setContextMenu(null)}
          onOpenPreview={(node) => void openFile(node)}
          onToggleExpand={(node) => toggleExpanded(node.path)}
          onAttachToPrompt={(node) => attachToPrompt(node.path)}
          onCopyRelativePath={(node) => copyText(node.relativePath, "Copied relative path")}
          onCopyFullPath={(node) => copyText(node.path, "Copied full path")}
          onRevealInFinder={(node) => void revealInFinder(node.path)}
        />
      )}
    </aside>
  );
}
