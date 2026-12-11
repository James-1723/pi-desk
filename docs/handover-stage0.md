# 交接文件：Pi Desk（Luther）類 VS Code 工作區佈局 + Claude 規劃／審查工作流程（階段 0 完成 → 準備進入階段 1）

## 0. 專案現況（請先讀，不要重做）
- 專案路徑：`/Users/alioth1225/Documents/College/Programming/Seld_Developed Programme/pi-gui/pi-desk`
- 技術：Tauri v2 + React 19 + Tailwind CSS，透過 `pi --mode rpc` 操作 Pi Coding Agent。
- **Git 狀態**：
  - `main` 與 `origin/main` 同步（commit `f13fdc1`）。
  - 目前位於分支 **`fix/mock-streaming-state`**，已推送至 `origin/fix/mock-streaming-state`（包含 commit `f80bb73`：`fix(mock): set isStreaming false before emitting agent_end` 與本交接文件），**尚未合併進 `main`**（待使用者測試確認後再合併）。
- **已完成項目**：
  - 三主題語意化外觀系統（`vogue` / `bauhaus` / `synthwave`）、Skills 選擇器、Mock 模式（`npm run dev`，`http://localhost:1420`）。
  - **階段 0（修 Mock bug）**：修正 [`src/pi/mockTransport.ts`](../src/pi/mockTransport.ts) 兩處（初始示範回應約 L590、使用者 prompt 回應約 L790），將 `this.isStreaming = false;` 移至 `emit("agent_end")` 之前，避免 `get_state` 讀到過期的 `isStreaming: true` 導致 Header 卡在 `RUN`、`+ NEW SESSION` 無法點擊。
- **階段 0 驗收結果**：
  - `npm run typecheck`：0 errors
  - `npm run build`：0 errors
  - 瀏覽器 Mock 模式（`1440×900`）：初始示範回應與手動送出 prompt 結束後，Header 皆正確回到 `LIVE`、`+ NEW SESSION ⌘N` 可點擊並能正常開新 session；三主題（`vogue` / `bauhaus` / `synthwave`）及從 `synthwave` 切回 `vogue` 均無殘留光暈或深色背景；0 JavaScript runtime console errors / 0 warnings。

## 1. 視覺與修改規範（沿用）
- **視覺不要調整。** 所有新增 UI 只能使用現有語意 CSS 變數：`--surface*`、`--ink*`、`--accent*`、`--rule*`、`--status-*`、`--diff-*`、`--terminal-*`、`--font-*`、`--radius-control`、`--glow*` 等。禁止寫死色碼、漸層、陰影、光暈與 `backdrop-filter`。
- 光暈只能透過 `.theme-glow*` class 加上，切回 `vogue` / `bauhaus` 時不可殘留。
- 若需新增 `--splitter-hover` 語意變數（面板分隔線 hover 色），三主題須各自定義（建議：`vogue` `#0C0C0C`、`bauhaus` `#1D4ED8`、`synthwave` `#00F0FF`），並先與使用者確認；否則直接重用 `--accent` / `--rule-strong`。
- 不重構無關程式碼，不修改或刪除現有事件處理、快捷鍵與元件 props 介面（僅允許新增）。

## 2. 已確認的技術與規格備忘（免重查）
- **現有快捷鍵（不可衝突）**：
  - `⌘↩` 發送 prompt、`⌘.` / `Esc` 中止或關閉設定、`⌘N` 新對話、`⌘O` 切換工作目錄、`⌘,` 設定、`⌘B` 切換 Sidebar、`⌘L` 切換 Log。
- **規劃新增快捷鍵（零衝突）**：
  - `⌘B` 切換 Primary Sidebar（補齊瀏覽器 Mock 模式支援）、`⌘J` 切換 Bottom Panel、`⌘⌥B` 切換 Secondary Sidebar（Plan 面板）、`⌘⇧E` 開啟 Explorer、`` Ctrl+` `` 切換並聚焦 Terminal 分頁（`⌘L` 保留為切換並聚焦 Log 分頁）。
- **Pi Coding Agent (`pi`)**：
  - Session 存於 `~/.pi/agent/sessions/<encoded-cwd>/*.jsonl`（v3 header + 樹狀 `id`/`parentId` entries，與 [`src/pi/protocol.ts`](../src/pi/protocol.ts) 一致）。
  - RPC 已支援 `switch_session` 與 `set_model`；本機 LM Studio（`http://localhost:1234/v1`）透過 `~/.pi/agent/models.json` 註冊 `lmstudio` provider（`api: "openai-completions"`）。
- **Claude CLI (`claude -p`)**：
  - 支援 `-p`、`--output-format json`、`--allowedTools`、`--json-schema`（優先讀 `structured_output`，再 fallback 解析 `result`）。
- **`verify_action.py` 審查提示詞**：
  - `CODE_PROMPT` 要求第一行為 `VERDICT: PASS` / `VERDICT: FAIL`，繁體中文列出問題與修正方案，程式碼維持英文；LM Studio 預設 `http://localhost:1234/v1/chat/completions`，`temperature: 0.3`，模型 `google/gemma-4-12b-qat` / `openai/gpt-oss-20b`。

## 3. 下一個 Session 的起手步驟（階段 1：佈局骨架）
1. **先確認分支狀態**：詢問使用者是否已測試完 `fix/mock-streaming-state`；若確認通過，先將 `fix/mock-streaming-state` 合併進 `main`（未同意前不 push `main`），再從 `main` 開新分支 `feat/layout-shell`。
2. **確認 `--splitter-hover`**：開始寫 CSS 前確認是否新增 `--splitter-hover` 或重用現有變數。
3. **實作階段 1（`feat/layout-shell`）**：
   - 安裝 `react-resizable-panels`。
   - 新增 `src/store/useLayoutStore.ts`（持久化各面板顯示／大小、Primary Sidebar view、Bottom Panel tab 至 `localStorage` + `luther-settings.json`，沿用 [`src/styles/theme.ts`](../src/styles/theme.ts) 模式防閃爍）。
   - 新增 `ActivityBar.tsx`、`PrimarySidebar.tsx`、`BottomPanel.tsx`、`SecondarySidebar.tsx`、`PanelResizeHandle.tsx`。
   - 更新 [`src/App.tsx`](../src/App.tsx)、[`src/components/header/HeaderBar.tsx`](../src/components/header/HeaderBar.tsx)（左／下／右三個切換按鈕）、[`src/components/sidebar/Sidebar.tsx`](../src/components/sidebar/Sidebar.tsx)、[`src/components/common/StderrLogDrawer.tsx`](../src/components/common/StderrLogDrawer.tsx)（移入 Bottom Panel 的 Log 分頁）、[`src-tauri/src/lib.rs`](../src-tauri/src/lib.rs)（View 選單）、[`README.md`](../README.md)。
   - 驗收：`npm run typecheck`、`npm run build`、`cargo check`、Mock 模式（`1440×900`）三主題截圖、重啟後佈局持久化確認、commit 並停下等使用者測試。

## 4. 後續階段總覽（階段 2–8）
- **階段 2 (`feat/explorer`)**：檔案樹（`notify` + `notify-debouncer-mini` + `ignore`）、git 狀態、唯讀 Shiki 預覽分頁、右鍵選單。
- **階段 3 (`feat/sessions-history`)**：歷史 Session 列表、搜尋、唯讀回顧（含 `BranchTreeSvg` 同步）、Resume（`switch_session`）。
- **階段 4 (`feat/terminal`)**：`@xterm/xterm` + `@xterm/addon-fit` + `portable-pty`、多分頁、主題配色、關閉清理子程序。
- **階段 5 (`feat/claude-workflow-mvp`)**：`Plan with Claude` → `PLAN.md`（附 round-trip 測試）→ Approve → 單步執行 → Claude 審查。
- **階段 6 (`feat/workflow-retry-verify`)**：Verify 指令、失敗自動交回 Pi、重試上限暫停決策列、Run all。
- **階段 7 (`feat/executors`)**：每步可選 Executor、設定頁管理、Review log 記錄模型與重試次數、自動 commit 開關。
- **階段 8 (`feat/review-policy-resume`)**：審查頻率（`every` / `core-only` / `local-first` 沿用 `verify_action.py`）與啟動時從 `PLAN.md` / `.pi-plan/plan.json` 恢復進度。
