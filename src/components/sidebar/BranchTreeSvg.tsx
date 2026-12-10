import type { SessionTreeNode } from "../../pi/protocol";

interface BranchTreeSvgProps {
  tree: SessionTreeNode[];
  leafId: string | null;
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

    // Place active-path child in the same lane so the primary line stays straight,
    // and push side branches to new lanes to the right.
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

export function BranchTreeSvg({ tree, leafId }: BranchTreeSvgProps) {
  const nodes = layoutTree(tree, leafId);

  if (nodes.length === 0) {
    return (
      <div className="p-4 border border-line bg-elevated">
        <div className="bauhaus-label text-label mb-1">EMPTY SESSION TREE</div>
        <p className="font-mono text-caption text-ink-soft leading-snug">
          Send a prompt to create the root entry. Entries are read via RPC{" "}
          <span className="font-bold text-jet">get_tree</span>.
        </p>
      </div>
    );
  }

  const ROW_H = 44;
  const LANE_W = 22;
  const PAD_X = 18;
  const PAD_Y = 20;
  const maxLane = Math.max(...nodes.map((n) => n.lane), 0);
  const graphWidth = PAD_X * 2 + (maxLane + 1) * LANE_W + 12;
  const svgHeight = PAD_Y * 2 + nodes.length * ROW_H;

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const nodeX = (lane: number) => PAD_X + lane * LANE_W;
  const nodeY = (row: number) => PAD_Y + row * ROW_H;

  return (
    <div className="relative select-none">
      <div className="flex items-start">
        {/* Orthogonal SVG graph column */}
        <svg
          width={graphWidth}
          height={svgHeight}
          className="shrink-0 block"
          aria-label="Session branch tree"
        >
          {/* Orthogonal right-angle polylines */}
          {nodes.map((node) => {
            if (!node.parentId) return null;
            const parent = byId.get(node.parentId);
            if (!parent) return null;
            const x1 = nodeX(parent.lane);
            const y1 = nodeY(parent.row);
            const x2 = nodeX(node.lane);
            const y2 = nodeY(node.row);
            const isActiveEdge = parent.isActivePath && node.isActivePath;
            const stroke = isActiveEdge ? "var(--taste-accent)" : "var(--taste-ink)";
            const strokeWidth = isActiveEdge ? 2.5 : 1.5;

            // Strict 90-degree orthogonal connector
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

          {/* Geometric nodes: squares for USER / branch points, circles for ASSISTANT */}
          {nodes.map((node) => {
            const cx = nodeX(node.lane);
            const cy = nodeY(node.row);
            const fill = node.isActivePath ? "var(--taste-accent)" : "var(--taste-elevated)";
            const stroke = "var(--taste-ink)";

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

        {/* Aligned node labels column (explicitly disabled for in-place switching per Pi RPC spec) */}
        <div className="flex-1 min-w-0 pt-[6px]">
          {nodes.map((node) => (
            <button
              key={`label-${node.id}`}
              type="button"
              disabled
              title="In-place branch navigation (navigateTree) is not exposed in Pi RPC mode; get_tree is read-only. Use fork or switch_session instead."
              style={{ height: `${ROW_H}px` }}
              className={`w-full text-left px-2 flex flex-col justify-center border-b border-line cursor-not-allowed ${
                node.isLeaf
                  ? "bg-blue text-accent-ink"
                  : node.isActivePath
                    ? "bg-accent-soft text-jet font-medium"
                    : "bg-surface text-ink-muted"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="bauhaus-label text-label truncate">
                  {node.role}
                  {node.label ? ` · ${node.label}` : ""}
                </span>
                {node.isLeaf && (
                  <span className="px-1 bg-elevated text-jet bauhaus-label text-label shrink-0">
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
