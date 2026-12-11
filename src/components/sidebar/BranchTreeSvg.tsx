import type { SessionTreeNode } from "../../pi/protocol";
import { useTheme } from "../../styles/theme";

interface BranchTreeSvgProps {
  tree: SessionTreeNode[];
  leafId: string | null;
  interactive?: boolean;
  onSelectNode?: (entryId: string) => void;
  emptyTitle?: string;
  emptyMessage?: string;
}

interface PositionedNode {
  id: string;
  parentId: string | null;
  lane: number;
  row: number;
  role: string;
  label: string;
  preview: string;
  isActivePath: boolean;
  isLeaf: boolean;
  isBranchPoint: boolean;
}

function summarizeEntry(node: SessionTreeNode): { role: string; preview: string } {
  const entry = node.entry;
  if (entry.type === "message" && "message" in entry && entry.message && typeof entry.message === "object") {
    const msg = entry.message as { role?: unknown; content?: unknown };
    const role = typeof msg.role === "string" ? msg.role : "msg";
    let text = "";
    if (typeof msg.content === "string") {
      text = msg.content;
    } else if (Array.isArray(msg.content)) {
      const firstText = msg.content.find(
        (c: unknown) =>
          Boolean(c) && typeof c === "object" && (c as { type?: unknown }).type === "text"
      ) as { text?: string } | undefined;
      text = firstText?.text ?? `[${msg.content.length} blocks]`;
    }
    return {
      role: role.toUpperCase(),
      preview: text.replace(/\s+/g, " ").trim().slice(0, 32) || role,
    };
  }
  return {
    role: entry.type.toUpperCase(),
    preview: node.label ?? entry.type,
  };
}

function collectActivePathIds(roots: SessionTreeNode[], leafId: string | null): Set<string> {
  const active = new Set<string>();
  if (!leafId) return active;

  const dfs = (node: SessionTreeNode): boolean => {
    if (node.entry.id === leafId) {
      active.add(node.entry.id);
      return true;
    }
    for (const child of node.children) {
      if (dfs(child)) {
        active.add(node.entry.id);
        return true;
      }
    }
    return false;
  };

  for (const root of roots) {
    dfs(root);
  }
  return active;
}

function layoutTree(roots: SessionTreeNode[], leafId: string | null): PositionedNode[] {
  const activeIds = collectActivePathIds(roots, leafId);
  const result: PositionedNode[] = [];
  let rowCursor = 0;
  let maxLane = 0;

  const visit = (node: SessionTreeNode, lane: number, parentId: string | null) => {
    const { role, preview } = summarizeEntry(node);
    const currentRow = rowCursor++;
    result.push({
      id: node.entry.id,
      parentId,
      lane,
      row: currentRow,
      role,
      label: node.label ?? "",
      preview,
      isActivePath: activeIds.has(node.entry.id),
      isLeaf: node.entry.id === leafId,
      isBranchPoint: node.children.length > 1,
    });

    const sortedChildren = [...node.children].sort((a, b) => {
      const aActive = activeIds.has(a.entry.id) ? 0 : 1;
      const bActive = activeIds.has(b.entry.id) ? 0 : 1;
      return aActive - bActive;
    });

    sortedChildren.forEach((child, idx) => {
      const childLane = idx === 0 ? lane : ++maxLane;
      visit(child, childLane, node.entry.id);
    });
  };

  roots.forEach((root, idx) => {
    const startLane = idx === 0 ? 0 : ++maxLane;
    visit(root, startLane, null);
  });

  return result;
}

export function BranchTreeSvg({
  tree,
  leafId,
  interactive = false,
  onSelectNode,
  emptyTitle,
  emptyMessage,
}: BranchTreeSvgProps) {
  const { isVogue, isSynthwave } = useTheme();
  const nodes = layoutTree(tree, leafId);
  const canSelect = Boolean(interactive && onSelectNode);
  const nodeTitle = canSelect
    ? "Inspect conversation up to this branch node (read-only)"
    : "In-place branch navigation (navigateTree) is not exposed in Pi RPC mode; get_tree is read-only. Use fork or switch_session instead.";

  if (nodes.length === 0) {
    if (isSynthwave) {
      return (
        <div className="p-4 rounded-control border border-rule bg-surface">
          <div className="theme-heading text-[11px] text-ink-muted mb-1.5">
            {emptyTitle ?? "EMPTY TREE"}
          </div>
          <p className="text-caption text-ink-soft leading-relaxed m-0">
            {emptyMessage ?? (
              <>
                Send a prompt to begin the session tree. Entries are read via{" "}
                <span className="font-mono text-ink">get_tree</span>.
              </>
            )}
          </p>
        </div>
      );
    }

    if (isVogue) {
      return (
        <div className="py-5 border-t border-b border-rule">
          <div className="theme-label text-ink-muted mb-1.5">
            {emptyTitle ?? "EMPTY TREE"}
          </div>
          <p className="text-caption text-ink-soft leading-relaxed m-0">
            {emptyMessage ?? (
              <>
                Send a prompt to begin the session tree. Entries are read via{" "}
                <span className="font-mono text-ink">get_tree</span>.
              </>
            )}
          </p>
        </div>
      );
    }

    return (
      <div className="p-4 border border-rule bg-surface-elevated">
        <div className="theme-label mb-1">{emptyTitle ?? "EMPTY SESSION TREE"}</div>
        <p className="font-mono text-caption text-ink-soft leading-snug">
          {emptyMessage ?? (
            <>
              Send a prompt to create the root entry. Entries are read via RPC{" "}
              <span className="font-bold text-ink">get_tree</span>.
            </>
          )}
        </p>
      </div>
    );
  }

  const ROW_H = isVogue ? 48 : 44;
  const LANE_W = isVogue ? 20 : 22;
  const PAD_X = 16;
  const PAD_Y = 22;
  const maxLane = Math.max(...nodes.map((n) => n.lane), 0);
  const graphWidth = PAD_X * 2 + (maxLane + 1) * LANE_W + 6;
  const svgHeight = PAD_Y * 2 + nodes.length * ROW_H;

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const nodeX = (lane: number) => PAD_X + lane * LANE_W;
  const nodeY = (row: number) => PAD_Y + row * ROW_H;

  // =========================================================================
  // Synthwave 1984 Outrun Branch Tree
  // - Violet (#7B2CBF) unselected nodes & secondary connectors
  // - Cyan active path, Pink accent ring on current leaf
  // =========================================================================
  if (isSynthwave) {
    return (
      <div className="relative select-none">
        <div className="flex items-start">
          <svg
            width={graphWidth}
            height={svgHeight}
            className="shrink-0 block"
            aria-label="Session branch tree"
          >
            {nodes.map((node) => {
              if (!node.parentId) return null;
              const parent = byId.get(node.parentId);
              if (!parent) return null;
              const x1 = nodeX(parent.lane);
              const y1 = nodeY(parent.row);
              const x2 = nodeX(node.lane);
              const y2 = nodeY(node.row);
              const isActiveEdge = parent.isActivePath && node.isActivePath;

              const points =
                x1 === x2
                  ? `${x1},${y1} ${x2},${y2}`
                  : `${x1},${y1} ${x2},${y1} ${x2},${y2}`;

              return (
                <polyline
                  key={`edge-${parent.id}-${node.id}`}
                  points={points}
                  fill="none"
                  stroke={isActiveEdge ? "var(--status-success)" : "var(--rule-strong)"}
                  strokeWidth={isActiveEdge ? 1.5 : 1}
                />
              );
            })}

            {nodes.map((node) => {
              const cx = nodeX(node.lane);
              const cy = nodeY(node.row);

              if (node.isActivePath) {
                return (
                  <g key={`node-${node.id}`}>
                    {node.isLeaf && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={7.5}
                        fill="var(--surface)"
                        stroke="var(--accent)"
                        strokeWidth={1.5}
                      />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={node.isLeaf ? 4 : 3.5}
                      fill={node.isLeaf ? "var(--accent)" : "var(--status-success)"}
                    />
                  </g>
                );
              }

              return (
                <circle
                  key={`node-${node.id}`}
                  cx={cx}
                  cy={cy}
                  r={4.5}
                  fill="var(--surface)"
                  stroke="var(--rule-strong)"
                  strokeWidth={1.5}
                />
              );
            })}
          </svg>

          <div className="flex-1 min-w-0 pt-[2px]">
            {nodes.map((node) => (
              <button
                key={`label-${node.id}`}
                type="button"
                disabled={!canSelect}
                aria-pressed={canSelect ? node.isLeaf : undefined}
                onClick={canSelect ? () => onSelectNode?.(node.id) : undefined}
                title={nodeTitle}
                style={{ height: `${ROW_H}px` }}
                className={`w-full text-left pl-1.5 pr-1 flex flex-col justify-center gap-0.5 border-b border-rule ${
                  canSelect
                    ? "cursor-pointer bg-surface-raised hover:bg-surface-subtle theme-interactive"
                    : "cursor-not-allowed bg-surface-raised"
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`theme-label truncate ${
                      node.isLeaf
                        ? "text-accent"
                        : node.isActivePath
                          ? "text-status-success"
                          : "text-ink-muted"
                    }`}
                  >
                    {node.role}
                    {node.label ? ` · ${node.label}` : ""}
                  </span>
                  {node.isLeaf && (
                    <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-accent shrink-0">
                      LEAF
                    </span>
                  )}
                </div>
                <span
                  className={`font-mono text-label truncate block leading-tight ${
                    node.isActivePath ? "text-ink" : "text-ink-muted"
                  }`}
                >
                  {node.preview}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // Vogue Editorial Hairline Branch Tree
  // - 1px hairline connectors
  // - 1px hairline hollow circles for nodes
  // - Crimson solid dot for current active branch
  // =========================================================================
  if (isVogue) {
    return (
      <div className="relative select-none">
        <div className="flex items-start">
          <svg
            width={graphWidth}
            height={svgHeight}
            className="shrink-0 block"
            aria-label="Session branch tree"
          >
            {/* 1px hairline orthogonal connectors */}
            {nodes.map((node) => {
              if (!node.parentId) return null;
              const parent = byId.get(node.parentId);
              if (!parent) return null;
              const x1 = nodeX(parent.lane);
              const y1 = nodeY(parent.row);
              const x2 = nodeX(node.lane);
              const y2 = nodeY(node.row);
              const isActiveEdge = parent.isActivePath && node.isActivePath;

              const points =
                x1 === x2
                  ? `${x1},${y1} ${x2},${y2}`
                  : `${x1},${y1} ${x2},${y1} ${x2},${y2}`;

              return (
                <polyline
                  key={`edge-${parent.id}-${node.id}`}
                  points={points}
                  fill="none"
                  stroke={isActiveEdge ? "var(--ink)" : "var(--rule-strong)"}
                  strokeWidth={1}
                />
              );
            })}

            {/* Nodes: 1px hairline hollow circle; current branch uses Crimson solid dot */}
            {nodes.map((node) => {
              const cx = nodeX(node.lane);
              const cy = nodeY(node.row);

              if (node.isActivePath) {
                return (
                  <g key={`node-${node.id}`}>
                    {node.isLeaf && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={7.5}
                        fill="var(--surface)"
                        stroke="var(--accent)"
                        strokeWidth={1}
                      />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={node.isLeaf ? 4 : 3.5}
                      fill="var(--accent)"
                    />
                  </g>
                );
              }

              return (
                <circle
                  key={`node-${node.id}`}
                  cx={cx}
                  cy={cy}
                  r={4.5}
                  fill="var(--surface)"
                  stroke="var(--ink)"
                  strokeWidth={1}
                />
              );
            })}
          </svg>

          {/* Editorial node labels separated by 1px hairlines */}
          <div className="flex-1 min-w-0 pt-[2px]">
            {nodes.map((node) => (
              <button
                key={`label-${node.id}`}
                type="button"
                disabled={!canSelect}
                aria-pressed={canSelect ? node.isLeaf : undefined}
                onClick={canSelect ? () => onSelectNode?.(node.id) : undefined}
                title={nodeTitle}
                style={{ height: `${ROW_H}px` }}
                className={`w-full text-left pl-1.5 pr-1 flex flex-col justify-center gap-0.5 border-b border-rule ${
                  canSelect
                    ? "cursor-pointer bg-surface hover:bg-surface-subtle theme-interactive"
                    : "cursor-not-allowed bg-surface"
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`theme-label truncate ${
                      node.isLeaf
                        ? "text-accent"
                        : node.isActivePath
                          ? "text-ink"
                          : "text-ink-muted"
                    }`}
                  >
                    {node.role}
                    {node.label ? ` · ${node.label}` : ""}
                  </span>
                  {node.isLeaf && (
                    <span className="font-display italic text-[11px] text-accent shrink-0">
                      current
                    </span>
                  )}
                </div>
                <span
                  className={`font-mono text-label truncate block leading-tight ${
                    node.isActivePath ? "text-ink-soft" : "text-ink-muted"
                  }`}
                >
                  {node.preview}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // Bauhaus 1923 Branch Tree (Preserved via Semantic Tokens)
  // =========================================================================
  return (
    <div className="relative select-none">
      <div className="flex items-start">
        <svg
          width={graphWidth}
          height={svgHeight}
          className="shrink-0 block"
          aria-label="Session branch tree"
        >
          {nodes.map((node) => {
            if (!node.parentId) return null;
            const parent = byId.get(node.parentId);
            if (!parent) return null;
            const x1 = nodeX(parent.lane);
            const y1 = nodeY(parent.row);
            const x2 = nodeX(node.lane);
            const y2 = nodeY(node.row);
            const isActiveEdge = parent.isActivePath && node.isActivePath;
            const stroke = isActiveEdge ? "var(--accent)" : "var(--ink)";
            const strokeWidth = isActiveEdge ? 2.5 : 1.5;

            const points =
              x1 === x2
                ? `${x1},${y1} ${x2},${y2}`
                : `${x1},${y1} ${x2},${y1} ${x2},${y2}`;

            return (
              <polyline
                key={`edge-${parent.id}-${node.id}`}
                points={points}
                fill="none"
                stroke={stroke}
                strokeWidth={strokeWidth}
              />
            );
          })}

          {nodes.map((node) => {
            const cx = nodeX(node.lane);
            const cy = nodeY(node.row);
            const fill = node.isActivePath ? "var(--accent)" : "var(--surface-elevated)";
            const stroke = "var(--ink)";

            if (node.role === "USER" || node.isBranchPoint) {
              const size = node.isLeaf ? 12 : 10;
              return (
                <rect
                  key={`node-${node.id}`}
                  x={cx - size / 2}
                  y={cy - size / 2}
                  width={size}
                  height={size}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={2}
                />
              );
            }

            return (
              <circle
                key={`node-${node.id}`}
                cx={cx}
                cy={cy}
                r={node.isLeaf ? 6.5 : 5.5}
                fill={fill}
                stroke={stroke}
                strokeWidth={2}
              />
            );
          })}
        </svg>

        <div className="flex-1 min-w-0 pt-[6px]">
          {nodes.map((node) => (
            <button
              key={`label-${node.id}`}
              type="button"
              disabled={!canSelect}
              aria-pressed={canSelect ? node.isLeaf : undefined}
              onClick={canSelect ? () => onSelectNode?.(node.id) : undefined}
              title={nodeTitle}
              style={{ height: `${ROW_H}px` }}
              className={`w-full text-left px-2 flex flex-col justify-center border-b border-rule ${
                canSelect ? "cursor-pointer theme-interactive" : "cursor-not-allowed"
              } ${
                node.isLeaf
                  ? "bg-accent text-accent-ink"
                  : node.isActivePath
                    ? `bg-accent-soft text-ink font-medium${canSelect ? " hover:bg-surface-elevated" : ""}`
                    : `bg-surface-subtle text-ink-muted${canSelect ? " hover:bg-surface-elevated hover:text-ink" : ""}`
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="theme-label truncate">
                  {node.role}
                  {node.label ? ` · ${node.label}` : ""}
                </span>
                {node.isLeaf && (
                  <span className="px-1 bg-surface-elevated text-ink theme-label shrink-0">
                    LEAF
                  </span>
                )}
              </div>
              <span className="font-mono text-label truncate block leading-tight">
                {node.preview}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
