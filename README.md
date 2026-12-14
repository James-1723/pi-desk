# Luther — macOS Native Desktop GUI for Pi Coding Agent

Luther is a native macOS desktop client (Apple Silicon / `aarch64-apple-darwin` first) for **Pi Coding Agent** (`pi --mode rpc`), built with **Tauri v2 (Rust)**, **React**, **TypeScript**, **Vite**, and **Tailwind CSS**, styled after **Bauhaus Poster 1923**.

## Prerequisites

- **macOS 12.0+** (Apple Silicon `aarch64-apple-darwin` recommended)
- **Xcode Command Line Tools**:
  ```bash
  xcode-select --install
  ```
- **Rust toolchain** (1.77+ via [rustup](https://rustup.rs/)):
  ```bash
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
  rustup target add aarch64-apple-darwin
  ```
- **Node.js 20+** and `npm`
- **Pi Coding Agent (`pi`)** installed and configured with at least one LLM provider:
  ```bash
  which pi
  pi --version
  ```

## Development

1. Install frontend dependencies:
   ```bash
   cd pi-desk
   npm install
   ```
2. **Browser preview (Mock RPC mode)** — inspects every UI state (streaming deltas, collapsed thinking, `read`/`write`/`edit`/`bash` tool cards including error state, token progress bar, SVG branch tree, stderr log drawer) without requiring a live `pi` subprocess:
   ```bash
   npm run dev
   ```
   Open `http://localhost:1420`.
3. **macOS desktop app development** (live Rust backend + `pi --mode rpc`):
   ```bash
   npm run tauri dev
   ```

## Packaging (`.app` and `.dmg`)

Build the macOS `.app` bundle and `.dmg` installer targeting Apple Silicon:

```bash
npm run tauri build -- --target aarch64-apple-darwin
```

Artifacts are emitted to:
- `src-tauri/target/aarch64-apple-darwin/release/bundle/macos/Luther.app`
- `src-tauri/target/aarch64-apple-darwin/release/bundle/dmg/Luther_0.1.0_aarch64.dmg`

## Opening an Unsigned `.app` on macOS

Code signing and Apple notarization are intentionally omitted for local builds. On first launch, macOS Gatekeeper will warn about an unidentified developer:

1. **Right-click** (or Control-click) `Luther.app` in Finder and choose **Open** (打開).
2. Click **Open** in the Gatekeeper confirmation dialog.
3. Alternatively, clear the quarantine attribute via Terminal:
   ```bash
   xattr -cr /Applications/Luther.app
   ```

### Adding Code Signing & Notarization Later

When ready to distribute signed builds, add the following fields under `bundle.macOS` in `src-tauri/tauri.conf.json`:

```json
{
  "bundle": {
    "macOS": {
      "minimumSystemVersion": "12.0",
      "signingIdentity": "Developer ID Application: YOUR NAME (TEAMID)",
      "hardenedRuntime": true,
      "entitlements": "Entitlements.plist",
      "providerShortName": "YOUR_TEAM_ID"
    }
  }
}
```

And export Apple credentials before running `npm run tauri build`:

```bash
export APPLE_SIGNING_IDENTITY="Developer ID Application: YOUR NAME (TEAMID)"
export APPLE_ID="you@example.com"
export APPLE_PASSWORD="app-specific-password"
export APPLE_TEAM_ID="YOUR_TEAM_ID"
```

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `⌘↩` | Send prompt |
| `⌘.` or `Esc` | Abort active run (`abort`) or close Settings |
| `⌘N` | New session (`new_session`) |
| `⌘O` | Switch working directory |
| `⌘B` | Toggle Primary Sidebar (Sessions / Explorer) |
| `⌘⇧E` | Open Explorer in Primary Sidebar |
| `⌘J` | Toggle Bottom Panel |
| `` Ctrl+` `` | Toggle and focus Terminal tab in Bottom Panel |
| `⌘L` | Toggle and focus `LOG` (stderr) tab in Bottom Panel |
| `⌘⌥B` | Toggle Secondary Sidebar (Plan & Review) |
| `⌘,` | Open Pi executable path settings |

## Architecture Notes

- **Zero Node/WebSocket middleman**: Rust (`src-tauri/src/pi/`) directly spawns `pi --mode rpc`, resolves login-shell `$PATH` (`$SHELL -ilc 'printf "%s" "$PATH"'` + Homebrew/Volta/nvm fallbacks), frames stdout strictly on LF (`0x0A`) so `U+2028`/`U+2029` inside JSON strings never corrupt records, and terminates the child cleanly on window close / app exit.
- **Resizable Workspace Shell**: Built with `react-resizable-panels` (Activity Bar, Primary Sidebar, Center Chat Stream, Bottom Panel with Terminal & Stderr Log tabs, Secondary Plan Sidebar) and persisted across restarts via `localStorage` + `tauri-plugin-store` (`luther-settings.json`).
- **Workspace Explorer & Shiki Preview**: Rust backend (`src-tauri/src/explorer.rs`) builds `.gitignore`-aware file trees via `ignore`, queries `git status --porcelain`, watches workspace changes via `notify` + `notify-debouncer-mini`, and serves safe read-only file previews rendered with the shared Shiki highlighter alongside Chat tabs.
- **Session History & Resume**: Rust backend (`src-tauri/src/sessions.rs`) discovers and parses Pi JSONL transcripts (`~/.pi/agent/sessions/<encoded-cwd>/*.jsonl`, strict LF framing) for search, read-only branch-synchronized review (`BranchTreeSvg`), and resuming via RPC `switch_session`.
- **Integrated PTY Terminal**: Rust backend (`src-tauri/src/terminal.rs`) manages multi-tab `portable-pty` shell sessions with base64 byte-safe streaming, dynamic resize, and automatic child-process cleanup on tab close, window close, and app exit, rendered with `@xterm/xterm` + `@xterm/addon-fit` themed from active semantic CSS variables (plus an interactive Mock PTY in browser preview mode).
- **Claude Plan, Verify, Retry, Executors, Review Policy & Auto-Resume Workflow (Stages 5–8)**: Secondary Sidebar (`⌘⌥B`) orchestrates `claude -p --output-format json --json-schema` (`src-tauri/src/claude.rs`) to generate structured `PLAN.md` checklists (with lossless round-trip codec + `npm test` verification), approval gating, per-step selectable Executor profiles (managed in Settings `⌘,` with live Pi `set_model` / `set_thinking_level` switching including local LM Studio models), single-step & `Run All` sequential dispatch, sandboxed workspace `verify` command execution (`workflow_run_verify`), configurable Review Policy (`every`, `core-only` with explicit/heuristic per-step `Core` flags, and `local-first` using `verify_action.py` `CODE_PROMPT` against local LM Studio `http://localhost:1234/v1/chat/completions` with automatic escalation to Claude on `FAIL` or connection error via `workflow_local_review_step`), automatic failure feedback retries back to Pi, a retry-limit Pause Decision Bar (`RETRY +1`, `SKIP STEP`, `FORCE PASS`, `STOP`), a persistent Review Log (`.pi-plan/review-log.json`), an optional Auto-Commit toggle (`workflow_auto_commit_step`), and automatic startup progress recovery reconciling `PLAN.md` and `.pi-plan/plan.json` with interrupted-step normalization.
- **Session Branch Tree (`get_tree`)**: Pi RPC mode exposes `get_tree` (read-only tree inspection), `fork`, `clone`, and `switch_session`, but does **not** expose an in-session `navigateTree` command. Accordingly, Luther renders the full SVG branch tree with active-path highlighting and marks individual tree nodes as disabled with an explicit protocol note.
- **Offline Typography**: `@fontsource/bodoni-moda`, `@fontsource/inter`, `@fontsource/space-grotesk`, `@fontsource/orbitron`, `@fontsource/rajdhani`, and `@fontsource/jetbrains-mono` are bundled locally into the app with zero external CDN dependencies.
