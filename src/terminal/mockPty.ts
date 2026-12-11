/**
 * Lightweight interactive mock PTY for browser preview mode (`npm run dev`).
 * Emits realistic VT100/ANSI sequences so multi-tab terminals, theming, resize,
 * command input, and process exit can be verified without Tauri desktop runtime.
 */

export interface MockPtyHandle {
  id: string;
  shell: string;
  cwd: string;
  write: (data: string) => void;
  resize: (cols: number, rows: number) => void;
  kill: () => void;
}

const MOCK_FS_FILES = [
  "README.md",
  "docs/",
  "index.html",
  "package.json",
  "src/",
  "src-tauri/",
  "tailwind.config.ts",
  "tsconfig.json",
  "vite.config.ts",
];

let mockSeq = 1;

function formatPromptDir(cwd: string): string {
  const normalized = cwd.replace(/\/+$/, "") || "/";
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length <= 2) return normalized;
  return `~/${parts.slice(-2).join("/")}`;
}

export function spawnMockPty(
  initialCwd: string,
  onOutput: (chunk: string) => void,
  onExit: (code: number) => void
): MockPtyHandle {
  const id = `mock-term-${mockSeq++}`;
  const shell = "zsh";
  let cwd = initialCwd || "/workspace/pi-desk";
  let alive = true;
  let line = "";
  let history: string[] = [];
  let historyIdx = -1;
  let cols = 80;
  let rows = 24;

  const emit = (text: string) => {
    if (!alive) return;
    onOutput(text);
  };

  const renderPrompt = () => {
    const dir = formatPromptDir(cwd);
    emit(`\x1b[1;34m${dir}\x1b[0m \x1b[32m%\x1b[0m `);
  };

  const replaceCurrentLine = (next: string) => {
    if (line.length > 0) {
      emit("\b \b".repeat(line.length));
    }
    line = next;
    if (line.length > 0) {
      emit(line);
    }
  };

  const runCommand = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      renderPrompt();
      return;
    }

    history = [...history.filter((h) => h !== trimmed), trimmed];
    historyIdx = history.length;

    const [cmd, ...args] = trimmed.split(/\s+/);
    const argStr = args.join(" ");

    switch (cmd) {
      case "help":
        emit(
          [
            "\x1b[1mAvailable mock commands:\x1b[0m",
            "  help        Show this command reference",
            "  pwd         Print current working directory",
            "  ls          List mock workspace entries",
            "  cd <dir>    Change mock working directory",
            "  git status  Show mock git workspace status",
            "  echo <msg>  Print text",
            "  colors      Render ANSI 16-color theme test strip",
            "  size        Print current terminal cols x rows",
            "  clear       Clear viewport",
            "  exit        Terminate this mock shell session",
            "",
          ].join("\r\n")
        );
        renderPrompt();
        return;

      case "pwd":
        emit(`${cwd}\r\n`);
        renderPrompt();
        return;

      case "ls":
        emit(`${MOCK_FS_FILES.join("  ")}\r\n`);
        renderPrompt();
        return;

      case "cd": {
        if (!argStr || argStr === "~") {
          cwd = initialCwd || "/workspace/pi-desk";
        } else if (argStr === "..") {
          const parts = cwd.replace(/\/+$/, "").split("/").filter(Boolean);
          parts.pop();
          cwd = "/" + parts.join("/");
        } else if (argStr.startsWith("/")) {
          cwd = argStr;
        } else {
          cwd = `${cwd.replace(/\/+$/, "")}/${argStr.replace(/\/+$/, "")}`;
        }
        renderPrompt();
        return;
      }

      case "echo":
        emit(`${argStr}\r\n`);
        renderPrompt();
        return;

      case "whoami":
        emit("luther\r\n");
        renderPrompt();
        return;

      case "uname":
        emit("Darwin Luther-Mock-PTY 24.0.0 arm64\r\n");
        renderPrompt();
        return;

      case "date":
        emit(`${new Date().toString()}\r\n`);
        renderPrompt();
        return;

      case "size":
        emit(`${cols}x${rows}\r\n`);
        renderPrompt();
        return;

      case "clear":
        emit("\x1b[2J\x1b[H");
        renderPrompt();
        return;

      case "colors": {
        const normal = [30, 31, 32, 33, 34, 35, 36, 37]
          .map((c) => `\x1b[${c}m■ ${c}\x1b[0m`)
          .join(" ");
        const bright = [90, 91, 92, 93, 94, 95, 96, 97]
          .map((c) => `\x1b[${c}m■ ${c}\x1b[0m`)
          .join(" ");
        emit(`${normal}\r\n${bright}\r\n`);
        renderPrompt();
        return;
      }

      case "git":
        if (args[0] === "status") {
          emit(
            [
              "On branch \x1b[32mfeat/terminal\x1b[0m",
              "Changes not staged for commit:",
              "  \x1b[33mmodified:\x1b[0m   src/components/layout/BottomPanel.tsx",
              "  \x1b[32mnew file:\x1b[0m   src/components/terminal/TerminalPanel.tsx",
              "",
            ].join("\r\n")
          );
        } else {
          emit(`git: mock subcommand '${args[0] ?? ""}' ready\r\n`);
        }
        renderPrompt();
        return;

      case "exit":
        emit("logout\r\n");
        alive = false;
        onExit(0);
        return;

      default:
        emit(`\x1b[31mzsh: mock command not found: ${cmd}\x1b[0m (try "help")\r\n`);
        renderPrompt();
        return;
    }
  };

  // Emit initial banner on next tick so xterm is attached and ready
  queueMicrotask(() => {
    if (!alive) return;
    emit(
      `\x1b[90m[MOCK PTY] Luther integrated terminal · ${cwd} · type "help" or "colors"\x1b[0m\r\n`
    );
    renderPrompt();
  });

  return {
    id,
    shell,
    cwd,
    write(data: string) {
      if (!alive) return;

      // Handle ANSI arrow keys for command history
      if (data === "\x1b[A") {
        if (history.length > 0 && historyIdx > 0) {
          historyIdx -= 1;
          replaceCurrentLine(history[historyIdx] ?? "");
        }
        return;
      }
      if (data === "\x1b[B") {
        if (history.length > 0 && historyIdx < history.length - 1) {
          historyIdx += 1;
          replaceCurrentLine(history[historyIdx] ?? "");
        } else {
          historyIdx = history.length;
          replaceCurrentLine("");
        }
        return;
      }
      // Ignore other CSI escape sequences cleanly in mock mode
      if (data.startsWith("\x1b")) {
        return;
      }

      for (const ch of data) {
        if (!alive) break;
        const code = ch.charCodeAt(0);

        if (ch === "\r" || ch === "\n") {
          emit("\r\n");
          const current = line;
          line = "";
          runCommand(current);
        } else if (ch === "\x7f" || ch === "\b") {
          if (line.length > 0) {
            line = line.slice(0, -1);
            emit("\b \b");
          }
        } else if (ch === "\x03") {
          // Ctrl+C
          line = "";
          emit("^C\r\n");
          renderPrompt();
        } else if (ch === "\x04") {
          // Ctrl+D
          if (line.length === 0) {
            emit("\r\nlogout\r\n");
            alive = false;
            onExit(0);
          }
        } else if (ch === "\x0c") {
          // Ctrl+L
          emit("\x1b[2J\x1b[H");
          renderPrompt();
          if (line.length > 0) {
            emit(line);
          }
        } else if (ch === "\x15") {
          // Ctrl+U
          replaceCurrentLine("");
        } else if (code >= 0x20) {
          line += ch;
          emit(ch);
        }
      }
    },
    resize(nextCols: number, nextRows: number) {
      cols = nextCols;
      rows = nextRows;
    },
    kill() {
      alive = false;
    },
  };
}
