import { detectLanguageFromPath } from "../utils/shikiHighlighter";

export type GitFileStatus = "M" | "A" | "D" | "R" | "U" | "C";

export interface FileTreeNode {
  name: string;
  path: string;
  relativePath: string;
  isDir: boolean;
  size?: number;
  children?: FileTreeNode[];
}

export interface ReadFilePayload {
  path: string;
  relativePath: string;
  content: string;
  language: string;
  sizeBytes: number;
  lineCount: number;
  isBinary: boolean;
  truncated: boolean;
}

interface MockFileSpec {
  relativePath: string;
  content: string;
  status?: GitFileStatus;
  hidden?: boolean;
  isBinary?: boolean;
}

const MOCK_FILES: readonly MockFileSpec[] = [
  {
    relativePath: ".gitignore",
    hidden: true,
    content: `node_modules/\ndist/\nsrc-tauri/target/\n.DS_Store\n`,
  },
  {
    relativePath: "docs/handover-stage0.md",
    status: "U",
    content: `# Luther — Pi Desk Handover\n\n## Stage 2: Workspace Explorer\n- File tree powered by \`ignore\` + \`notify-debouncer-mini\`\n- Live git status badges (\`M\` / \`A\` / \`U\` / \`D\` / \`R\` / \`C\`)\n- Read-only Shiki preview tabs alongside Chat\n- Right-click context menu (Open Preview, Attach to Prompt, Copy Path, Reveal in Finder)\n`,
  },
  {
    relativePath: "src/App.tsx",
    status: "M",
    content: `import { Group, Panel } from "react-resizable-panels";\nimport { ActivityBar } from "./components/layout/ActivityBar";\nimport { PrimarySidebar } from "./components/layout/PrimarySidebar";\nimport { BottomPanel } from "./components/layout/BottomPanel";\nimport { SecondarySidebar } from "./components/layout/SecondarySidebar";\n\nexport default function App() {\n  return (\n    <div className="h-screen w-screen flex flex-col bg-surface text-ink overflow-hidden">\n      {/* ActivityBar + PrimarySidebar + Center Tabs + SecondarySidebar */}\n    </div>\n  );\n}\n`,
  },
  {
    relativePath: "src/store/useLayoutStore.ts",
    status: "A",
    content: `import { create } from "zustand";\n\nexport type PrimarySidebarView = "sessions" | "explorer";\nexport type BottomPanelTab = "terminal" | "log";\n\nexport const LAYOUT_BOUNDS = {\n  primarySidebar: { min: 200, max: 480, default: 280 },\n  secondarySidebar: { min: 240, max: 520, default: 320 },\n  bottomPanel: { min: 120, max: 520, default: 220 },\n} as const;\n`,
  },
  {
    relativePath: "src/store/usePiStore.ts",
    content: `import { create } from "zustand";\nimport type { PiTransport } from "../pi/transport";\n\n// Manages Pi Coding Agent JSONL RPC session state, tool calls, and streaming deltas.\nexport type ConnectionStatus =\n  | "idle"\n  | "connecting"\n  | "connected"\n  | "streaming"\n  | "error"\n  | "not_found"\n  | "exited";\n`,
  },
  {
    relativePath: "src/styles/theme.ts",
    content: `export type ThemeId = "vogue" | "bauhaus" | "synthwave";\n\nexport const THEME_ORDER: readonly ThemeId[] = ["vogue", "bauhaus", "synthwave"] as const;\n\nexport function getNextTheme(current: ThemeId): ThemeId {\n  const idx = THEME_ORDER.indexOf(current);\n  return THEME_ORDER[(idx + 1) % THEME_ORDER.length];\n}\n`,
  },
  {
    relativePath: "src-tauri/src/pi/io.rs",
    status: "M",
    content: `use tokio::io::{AsyncBufReadExt, BufReader};\n\n/// Reads LF-delimited JSONL records without splitting on U+2028 / U+2029.\npub async fn read_lf_line<R: AsyncBufReadExt + Unpin>(\n    reader: &mut BufReader<R>,\n    buf: &mut Vec<u8>,\n) -> std::io::Result<Option<String>> {\n    buf.clear();\n    let n = reader.read_until(b'\\n', buf).await?;\n    if n == 0 {\n        return Ok(None);\n    }\n    if buf.ends_with(b"\\n") {\n        buf.pop();\n    }\n    if buf.ends_with(b"\\r") {\n        buf.pop();\n    }\n    Ok(Some(String::from_utf8_lossy(buf).into_owned()))\n}\n`,
  },
  {
    relativePath: "src-tauri/Cargo.toml",
    content: `[package]\nname = "luther"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\nignore = "0.4"\nnotify = "7"\nnotify-debouncer-mini = "0.5"\ntauri = { version = "2", features = [] }\n`,
  },
  {
    relativePath: "package.json",
    content: `{\n  "name": "luther-pi-desk",\n  "private": true,\n  "version": "0.1.0",\n  "type": "module",\n  "scripts": {\n    "dev": "vite",\n    "build": "tsc --noEmit && vite build",\n    "typecheck": "tsc --noEmit"\n  }\n}\n`,
  },
  {
    relativePath: "README.md",
    content: `# Luther — macOS Native Desktop GUI for Pi Coding Agent\n\nNative Tauri v2 + React 19 desktop client for \`pi --mode rpc\` with Vogue Editorial, Bauhaus 1923, and Synthwave 1984 themes.\n`,
  },
  {
    relativePath: "assets/logo.png",
    content: "",
    isBinary: true,
  },
];

const dynamicMockFiles = new Map<string, MockFileSpec>();

export function upsertMockWorkspaceFile(
  relativePath: string,
  content: string,
  status: GitFileStatus = "M"
): void {
  const normalized = relativePath.replace(/^\/+/, "");
  dynamicMockFiles.set(normalized, {
    relativePath: normalized,
    content,
    status,
  });
}

export function getMockWorkspaceFileContent(relativePath: string): string | null {
  const normalized = relativePath.replace(/^\/+/, "");
  const dyn = dynamicMockFiles.get(normalized);
  if (dyn) return dyn.content;
  const base = MOCK_FILES.find((f) => f.relativePath === normalized);
  return base ? base.content : null;
}

function getAllMockFiles(): MockFileSpec[] {
  const byPath = new Map<string, MockFileSpec>();
  for (const file of MOCK_FILES) {
    byPath.set(file.relativePath, file);
  }
  for (const [rel, file] of dynamicMockFiles.entries()) {
    byPath.set(rel, file);
  }
  return Array.from(byPath.values());
}

function joinPath(root: string, rel: string): string {
  const cleanRoot = root.replace(/\/+$/, "");
  return `${cleanRoot}/${rel}`;
}

export function buildMockWorkspaceTree(cwd: string, showHidden: boolean): FileTreeNode[] {
  interface DraftNode {
    name: string;
    path: string;
    relativePath: string;
    isDir: boolean;
    size?: number;
    children: Map<string, DraftNode>;
  }

  const rootMap = new Map<string, DraftNode>();

  for (const file of getAllMockFiles()) {
    if (file.hidden && !showHidden) continue;
    const parts = file.relativePath.split("/");
    let current = rootMap;
    let relAccum = "";

    parts.forEach((part, idx) => {
      relAccum = relAccum ? `${relAccum}/${part}` : part;
      const isLast = idx === parts.length - 1;
      let existing = current.get(part);
      if (!existing) {
        existing = {
          name: part,
          path: joinPath(cwd, relAccum),
          relativePath: relAccum,
          isDir: !isLast,
          size: isLast ? (file.isBinary ? 4_096 : new TextEncoder().encode(file.content).length) : undefined,
          children: new Map(),
        };
        current.set(part, existing);
      }
      current = existing.children;
    });
  }

  const finalize = (map: Map<string, DraftNode>): FileTreeNode[] => {
    const nodes: FileTreeNode[] = Array.from(map.values()).map((n) => ({
      name: n.name,
      path: n.path,
      relativePath: n.relativePath,
      isDir: n.isDir,
      size: n.size,
      children: n.isDir ? finalize(n.children) : undefined,
    }));
    nodes.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });
    return nodes;
  };

  return finalize(rootMap);
}

export function getMockGitStatus(): Record<string, GitFileStatus> {
  const out: Record<string, GitFileStatus> = {};
  for (const file of getAllMockFiles()) {
    if (file.status) {
      out[file.relativePath] = file.status;
    }
  }
  return out;
}

export function readMockWorkspaceFile(cwd: string, targetPath: string): ReadFilePayload {
  const cleanRoot = cwd.replace(/\/+$/, "");
  const relative = targetPath.startsWith(`${cleanRoot}/`)
    ? targetPath.slice(cleanRoot.length + 1)
    : targetPath;

  const found = getAllMockFiles().find((f) => f.relativePath === relative);
  if (!found) {
    return {
      path: targetPath,
      relativePath: relative,
      content: `// Mock file preview unavailable for ${relative}\n`,
      language: detectLanguageFromPath(targetPath),
      sizeBytes: 48,
      lineCount: 1,
      isBinary: false,
      truncated: false,
    };
  }

  if (found.isBinary) {
    return {
      path: targetPath,
      relativePath: found.relativePath,
      content: "",
      language: "text",
      sizeBytes: 4_096,
      lineCount: 0,
      isBinary: true,
      truncated: false,
    };
  }

  const bytes = new TextEncoder().encode(found.content).length;
  const lines = found.content ? found.content.split("\n").length : 0;
  return {
    path: targetPath,
    relativePath: found.relativePath,
    content: found.content,
    language: detectLanguageFromPath(found.relativePath),
    sizeBytes: bytes,
    lineCount: lines,
    isBinary: false,
    truncated: false,
  };
}
