import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { isTauriRuntime } from "../../pi/transport";
import { usePiStore } from "../../store/usePiStore";
import { useWorkflowStore } from "../../store/useWorkflowStore";
import { useTheme, type ThemeId } from "../../styles/theme";
import { ExecutorSettingsSection } from "./ExecutorSettingsSection";

const THEME_OPTIONS: Array<{
  id: ThemeId;
  title: string;
  subtitle: string;
  swatches: [string, string, string, string];
}> = [
  {
    id: "vogue",
    title: "Vogue Editorial",
    subtitle: "Ivory · Jet · Crimson · Editorial Serif",
    swatches: ["#FAF8F5", "#0C0C0C", "#B91C1C", "#D8D4CC"],
  },
  {
    id: "bauhaus",
    title: "Bauhaus 1923",
    subtitle: "Paper · Jet · Primary · Geometric Sans",
    swatches: ["#F3EFE2", "#111111", "#1D4ED8", "#F4B400"],
  },
  {
    id: "synthwave",
    title: "Synthwave 1984",
    subtitle: "Outrun · Pink · Cyan · Orbitron",
    swatches: ["#0D0221", "#7B2CBF", "#FF2A85", "#00F0FF"],
  },
];

function ThemeSwatchStrip({
  swatches,
  label,
}: {
  swatches: [string, string, string, string];
  label: string;
}) {
  return (
    <span
      aria-label={`${label} palette preview`}
      className="inline-flex items-stretch h-4 rounded-control border border-rule-strong overflow-hidden shrink-0"
    >
      {swatches.map((hex) => (
        <span
          key={hex}
          aria-hidden="true"
          className="w-3.5 h-full block"
          style={{ backgroundColor: hex }}
        />
      ))}
    </span>
  );
}

/**
 * Docked Settings drawer (NO translucent overlay/backdrop).
 * Allows switching visual themes (persisted via tauri-plugin-store) and inspecting/overriding `pi` and `claude` binary paths.
 */
export function SettingsPanel() {
  const { theme, setTheme, isVogue, isSynthwave } = useTheme();
  const settingsOpen = usePiStore((s) => s.settingsOpen);
  const piPathInfo = usePiStore((s) => s.piPathInfo);
  const transportMode = usePiStore((s) => s.transportMode);
  const tauriAvailable = usePiStore((s) => s.tauriAvailable);
  const setSettingsOpen = usePiStore((s) => s.setSettingsOpen);
  const setCustomPiPath = usePiStore((s) => s.setCustomPiPath);
  const skillsDir = usePiStore((s) => s.skillsDir);
  const availableSkills = usePiStore((s) => s.availableSkills);
  const setSkillsDir = usePiStore((s) => s.setSkillsDir);
  const claudePathInfo = useWorkflowStore((s) => s.claudePathInfo);
  const refreshClaudePath = useWorkflowStore((s) => s.refreshClaudePath);
  const setCustomClaudePath = useWorkflowStore((s) => s.setCustomClaudePath);

  const [draftPath, setDraftPath] = useState(piPathInfo?.customPath ?? "");
  const [draftClaudePath, setDraftClaudePath] = useState(claudePathInfo?.customPath ?? "");
  const [draftSkillsDir, setDraftSkillsDir] = useState(skillsDir);
  const [saving, setSaving] = useState(false);
  const [savingClaude, setSavingClaude] = useState(false);

  useEffect(() => {
    setDraftPath(piPathInfo?.customPath ?? "");
  }, [piPathInfo?.customPath, settingsOpen]);

  useEffect(() => {
    setDraftClaudePath(claudePathInfo?.customPath ?? "");
  }, [claudePathInfo?.customPath, settingsOpen]);

  useEffect(() => {
    if (settingsOpen) {
      void refreshClaudePath();
    }
  }, [settingsOpen, refreshClaudePath]);

  useEffect(() => {
    setDraftSkillsDir(skillsDir);
  }, [skillsDir, settingsOpen]);

  if (!settingsOpen) return null;

  const handleBrowseBinary = async () => {
    if (!isTauriRuntime()) return;
    try {
      const selected = await openDialog({
        directory: false,
        multiple: false,
        title: "Select pi Executable",
      });
      if (typeof selected === "string" && selected.trim()) {
        setDraftPath(selected);
      }
    } catch {
      // Cancelled
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await setCustomPiPath(draftPath.trim() ? draftPath.trim() : null);
      setSettingsOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    try {
      setDraftPath("");
      await setCustomPiPath(null);
    } finally {
      setSaving(false);
    }
  };

  const handleBrowseClaudeBinary = async () => {
    if (!isTauriRuntime()) return;
    try {
      const selected = await openDialog({
        directory: false,
        multiple: false,
        title: "Select claude Executable",
      });
      if (typeof selected === "string" && selected.trim()) {
        setDraftClaudePath(selected);
      }
    } catch {
      // Cancelled
    }
  };

  const handleSaveClaude = async () => {
    setSavingClaude(true);
    try {
      await setCustomClaudePath(draftClaudePath.trim() ? draftClaudePath.trim() : null);
    } finally {
      setSavingClaude(false);
    }
  };

  const handleResetClaude = async () => {
    setSavingClaude(true);
    try {
      setDraftClaudePath("");
      await setCustomClaudePath(null);
    } finally {
      setSavingClaude(false);
    }
  };

  const handleBrowseSkillsDir = async () => {
    if (!isTauriRuntime()) return;
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        title: "Select Skills Directory",
      });
      if (typeof selected === "string" && selected.trim()) {
        setDraftSkillsDir(selected);
      }
    } catch {
      // Cancelled
    }
  };

  const handleSaveSkillsDir = async () => {
    await setSkillsDir(draftSkillsDir.trim() || "~/.agents/skills");
  };

  const handleResetSkillsDir = async () => {
    setDraftSkillsDir("~/.agents/skills");
    await setSkillsDir("~/.agents/skills");
  };

  // =========================================================================
  // Synthwave 1984 Outrun Settings Drawer
  // =========================================================================
  if (isSynthwave) {
    return (
      <aside
        aria-label="Pi executable settings"
        className="w-full sm:w-[360px] lg:w-[380px] max-w-full shrink-0 h-full bg-surface-raised border-l border-rule-strong flex flex-col overflow-hidden z-30"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-rule-strong flex items-baseline justify-between gap-4 bg-surface">
          <div>
            <div className="theme-label text-status-success mb-1">SYSTEM // CONFIG</div>
            <h2 className="theme-heading text-[20px] leading-none text-ink theme-glow-text m-0">
              SETTINGS
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="theme-label text-ink-soft hover:text-accent theme-interactive py-1"
          >
            CLOSE ×
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 divide-y divide-rule">
          {/* Theme Switcher — 3 Options with Color Swatch Previews */}
          <div className="pb-5 flex flex-col gap-3">
            <div className="theme-heading text-[12px] text-ink-muted">APPEARANCE · THEME</div>
            <div className="flex flex-col gap-2">
              {THEME_OPTIONS.map((opt) => {
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void setTheme(opt.id)}
                    className={`w-full text-left py-2.5 px-3 rounded-control border flex items-center justify-between gap-3 theme-interactive ${
                      active
                        ? "border-accent bg-surface theme-glow"
                        : "border-rule bg-surface-subtle hover:border-rule-strong"
                    }`}
                  >
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                            active
                              ? "bg-status-success"
                              : "border border-rule-strong bg-surface"
                          }`}
                        />
                        <span
                          className={`theme-heading text-[12px] leading-tight truncate ${
                            active ? "text-status-success" : "text-ink"
                          }`}
                        >
                          {opt.title}
                        </span>
                      </div>
                      <span className="text-caption text-ink-muted truncate pl-4">
                        {opt.subtitle}
                      </span>
                    </div>
                    <ThemeSwatchStrip swatches={opt.swatches} label={opt.title} />
                  </button>
                );
              })}
            </div>
            <p className="text-caption text-ink-muted leading-relaxed m-0">
              Saved automatically via{" "}
              <span className="font-mono text-ink-soft">tauri-plugin-store</span>.
            </p>
          </div>

          {/* Active Transport */}
          <div className="py-5 flex flex-col gap-2">
            <div className="theme-heading text-[12px] text-ink-muted">ACTIVE TRANSPORT</div>
            <div className="flex items-center justify-between gap-2">
              <span className="theme-label text-status-success">
                {transportMode === "mock" ? "MOCK MODE" : "TAURI RPC"}
              </span>
              <span className="font-mono text-caption text-ink-muted">
                {tauriAvailable ? "macOS Tauri Host" : "Browser Preview"}
              </span>
            </div>
          </div>

          {/* Resolved Pi Executable */}
          <div className="py-5 flex flex-col gap-2">
            <div className="theme-heading text-[12px] text-ink-muted">RESOLVED PI EXECUTABLE</div>
            <div className="font-mono text-caption break-all py-2 px-3 rounded-control border border-rule bg-terminal-bg text-terminal-text">
              {piPathInfo?.path ?? (tauriAvailable ? "(Not found)" : "(Mock transport active)")}
            </div>
          </div>

          {/* Custom Pi Path Override */}
          <div className="py-5 flex flex-col gap-3">
            <label htmlFor="custom-pi-path" className="theme-heading text-[12px] text-ink-muted">
              CUSTOM PI PATH OVERRIDE
            </label>
            <div className="flex items-stretch rounded-control border border-rule-strong bg-surface focus-within:border-status-success theme-focus-glow theme-interactive">
              <input
                id="custom-pi-path"
                type="text"
                value={draftPath}
                disabled={!tauriAvailable}
                onChange={(e) => setDraftPath(e.target.value)}
                placeholder="/opt/homebrew/bin/pi"
                className="flex-1 min-w-0 px-3 py-2 bg-transparent text-ink placeholder:text-ink-muted disabled:text-ink-muted font-mono text-caption focus-visible:outline-none"
              />
              <button
                type="button"
                disabled={!tauriAvailable}
                onClick={() => void handleBrowseBinary()}
                className="px-3 border-l border-rule-strong bg-surface-raised text-ink theme-label enabled:hover:text-status-success theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
              >
                PICK
              </button>
            </div>
            <p className="text-caption text-ink-muted leading-relaxed m-0">
              Saved via <span className="font-mono text-ink-soft">tauri-plugin-store</span>. Leave
              blank to auto-discover from login shell{" "}
              <span className="font-mono text-ink-soft">$PATH</span> + Homebrew + nvm/volta.
            </p>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={!tauriAvailable || saving}
                onClick={() => void handleSave()}
                className="py-2 px-3 rounded-control border border-accent bg-surface text-ink theme-label enabled:hover:bg-accent enabled:hover:text-accent-ink enabled:theme-glow theme-interactive disabled:border-rule disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
              >
                {saving ? "SAVING…" : "SAVE & APPLY"}
              </button>
              <button
                type="button"
                disabled={!tauriAvailable || saving}
                onClick={() => void handleReset()}
                className="py-2 px-3 rounded-control border border-rule-strong bg-surface text-ink theme-label enabled:hover:border-status-success enabled:hover:text-status-success theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
              >
                RESET AUTO
              </button>
            </div>
          </div>

          {/* Skills Directory */}
          <div className="py-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="skills-dir-input"
                className="theme-heading text-[12px] text-ink-muted"
              >
                SKILLS DIRECTORY
              </label>
              <span className="font-mono text-label text-ink-muted">
                {availableSkills.length} found
              </span>
            </div>
            <div className="flex items-stretch rounded-control border border-rule-strong bg-surface focus-within:border-status-success theme-focus-glow theme-interactive">
              <input
                id="skills-dir-input"
                type="text"
                value={draftSkillsDir}
                onChange={(e) => setDraftSkillsDir(e.target.value)}
                placeholder="~/.agents/skills"
                className="flex-1 min-w-0 px-3 py-2 bg-transparent text-ink placeholder:text-ink-muted font-mono text-caption focus-visible:outline-none"
              />
              <button
                type="button"
                disabled={!tauriAvailable}
                onClick={() => void handleBrowseSkillsDir()}
                className="px-3 border-l border-rule-strong bg-surface-raised text-ink theme-label enabled:hover:text-status-success theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
              >
                PICK
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => void handleSaveSkillsDir()}
                className="py-2 px-3 rounded-control border border-accent bg-surface text-ink theme-label hover:bg-accent hover:text-accent-ink theme-glow theme-interactive"
              >
                SAVE & SCAN
              </button>
              <button
                type="button"
                onClick={() => void handleResetSkillsDir()}
                className="py-2 px-3 rounded-control border border-rule-strong bg-surface text-ink theme-label hover:border-status-success hover:text-status-success theme-interactive"
              >
                DEFAULT
              </button>
            </div>
          </div>

          {/* Claude CLI Executable */}
          <div className="py-5 flex flex-col gap-3">
            <div className="theme-heading text-[12px] text-ink-muted">CLAUDE CLI EXECUTABLE</div>
            <div className="font-mono text-caption break-all py-2 px-3 rounded-control border border-rule bg-terminal-bg text-terminal-text">
              {claudePathInfo?.path ?? (tauriAvailable ? "(Not found)" : "(Mock Claude active)")}
            </div>
            <div className="flex items-stretch rounded-control border border-rule-strong bg-surface focus-within:border-status-success theme-focus-glow theme-interactive">
              <input
                id="custom-claude-path"
                type="text"
                value={draftClaudePath}
                disabled={!tauriAvailable}
                onChange={(e) => setDraftClaudePath(e.target.value)}
                placeholder="/opt/homebrew/bin/claude"
                className="flex-1 min-w-0 px-3 py-2 bg-transparent text-ink placeholder:text-ink-muted disabled:text-ink-muted font-mono text-caption focus-visible:outline-none"
              />
              <button
                type="button"
                disabled={!tauriAvailable}
                onClick={() => void handleBrowseClaudeBinary()}
                className="px-3 border-l border-rule-strong bg-surface-raised text-ink theme-label enabled:hover:text-status-success theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
              >
                PICK
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={!tauriAvailable || savingClaude}
                onClick={() => void handleSaveClaude()}
                className="py-2 px-3 rounded-control border border-accent bg-surface text-ink theme-label enabled:hover:bg-accent enabled:hover:text-accent-ink enabled:theme-glow theme-interactive disabled:border-rule disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
              >
                {savingClaude ? "SAVING…" : "SAVE"}
              </button>
              <button
                type="button"
                disabled={!tauriAvailable || savingClaude}
                onClick={() => void handleResetClaude()}
                className="py-2 px-3 rounded-control border border-rule-strong bg-surface text-ink theme-label enabled:hover:border-status-success enabled:hover:text-status-success theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
              >
                RESET AUTO
              </button>
            </div>
          </div>

          {/* Workflow Executors & Auto-Commit */}
          <ExecutorSettingsSection />

          {piPathInfo?.mergedPath && (
            <div className="pt-5 flex flex-col gap-2">
              <div className="theme-heading text-[12px] text-ink-muted">MERGED LOGIN PATH</div>
              <div className="font-mono text-label break-all max-h-40 overflow-y-auto py-2 px-3 rounded-control border border-rule bg-terminal-bg text-ink-soft">
                {piPathInfo.mergedPath.split(":").join("\n")}
              </div>
            </div>
          )}
        </div>
      </aside>
    );
  }

  // =========================================================================
  // Vogue Editorial Settings Drawer
  // =========================================================================
  if (isVogue) {
    return (
      <aside
        aria-label="Pi executable settings"
        className="w-full sm:w-[360px] lg:w-[380px] max-w-full shrink-0 h-full bg-surface border-l border-rule flex flex-col overflow-hidden z-30"
      >
        {/* Masthead Header */}
        <div className="px-6 py-5 border-b border-rule flex items-baseline justify-between gap-4">
          <div>
            <div className="theme-label text-ink-muted mb-1">CONFIGURATION</div>
            <h2 className="font-display text-[24px] leading-none text-ink m-0">Settings</h2>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="theme-label text-ink-soft hover:text-accent theme-interactive py-1"
          >
            CLOSE ×
          </button>
        </div>

        {/* Hairline-separated Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 divide-y divide-rule">
          {/* Theme Switcher */}
          <div className="pb-6 flex flex-col gap-3">
            <div className="theme-label text-ink-muted">EDITION · THEME</div>
            <div className="flex flex-col border-t border-rule">
              {THEME_OPTIONS.map((opt) => {
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void setTheme(opt.id)}
                    className={`w-full text-left py-3 px-2 border-b border-rule flex items-center justify-between gap-3 theme-interactive ${
                      active ? "bg-surface-subtle" : "hover:bg-surface-subtle"
                    }`}
                  >
                    <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                      <span
                        className={`font-display text-[17px] leading-tight ${
                          active ? "text-accent" : "text-ink"
                        }`}
                      >
                        {opt.title}
                      </span>
                      <span className="theme-label text-ink-muted tracking-[0.12em]">
                        {opt.subtitle}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <ThemeSwatchStrip swatches={opt.swatches} label={opt.title} />
                      <span
                        aria-hidden="true"
                        className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                          active ? "bg-accent" : "border border-ink bg-surface"
                        }`}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="text-caption text-ink-muted leading-relaxed m-0">
              Saved automatically via <span className="font-mono text-ink-soft">tauri-plugin-store</span>.
            </p>
          </div>

          {/* Active Transport */}
          <div className="py-6 flex flex-col gap-2">
            <div className="theme-label text-ink-muted">ACTIVE TRANSPORT</div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-[18px] text-ink">
                {transportMode === "mock" ? "Mock Mode" : "Tauri RPC"}
              </span>
              <span className="font-mono text-caption text-ink-muted">
                {tauriAvailable ? "macOS Tauri Host" : "Browser Preview"}
              </span>
            </div>
          </div>

          {/* Resolved Pi Executable */}
          <div className="py-6 flex flex-col gap-2">
            <div className="theme-label text-ink-muted">RESOLVED PI EXECUTABLE</div>
            <div className="font-mono text-caption break-all py-2.5 px-3 border-t border-b border-rule bg-surface-subtle text-ink">
              {piPathInfo?.path ?? (tauriAvailable ? "(Not found)" : "(Mock transport active)")}
            </div>
          </div>

          {/* Custom Pi Path Override */}
          <div className="py-6 flex flex-col gap-3">
            <label htmlFor="custom-pi-path" className="theme-label text-ink-muted">
              CUSTOM PI PATH OVERRIDE
            </label>
            <div className="flex items-stretch border border-rule-strong">
              <input
                id="custom-pi-path"
                type="text"
                value={draftPath}
                disabled={!tauriAvailable}
                onChange={(e) => setDraftPath(e.target.value)}
                placeholder="/opt/homebrew/bin/pi"
                className="flex-1 min-w-0 px-3 py-2 bg-surface text-ink placeholder:text-ink-muted disabled:bg-surface-subtle disabled:text-ink-muted font-mono text-caption focus-visible:outline-none"
              />
              <button
                type="button"
                disabled={!tauriAvailable}
                onClick={() => void handleBrowseBinary()}
                className="px-3 border-l border-rule-strong bg-surface text-ink theme-label enabled:hover:bg-ink enabled:hover:text-accent-ink theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
              >
                PICK
              </button>
            </div>
            <p className="text-caption text-ink-muted leading-relaxed m-0">
              Saved via <span className="font-mono text-ink-soft">tauri-plugin-store</span>. Leave
              blank to auto-discover from login shell{" "}
              <span className="font-mono text-ink-soft">$PATH</span> + Homebrew + nvm/volta.
            </p>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={!tauriAvailable || saving}
                onClick={() => void handleSave()}
                className="py-2.5 px-3 border border-ink bg-ink text-accent-ink theme-label enabled:hover:bg-accent enabled:hover:border-accent theme-interactive disabled:border-rule disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
              >
                {saving ? "SAVING…" : "SAVE & APPLY"}
              </button>
              <button
                type="button"
                disabled={!tauriAvailable || saving}
                onClick={() => void handleReset()}
                className="py-2.5 px-3 border border-rule-strong bg-surface text-ink theme-label enabled:hover:border-ink enabled:hover:bg-ink enabled:hover:text-accent-ink theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
              >
                RESET AUTO
              </button>
            </div>
          </div>

          {/* Skills Directory */}
          <div className="py-6 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="skills-dir-input" className="theme-label text-ink-muted">
                SKILLS DIRECTORY
              </label>
              <span className="font-mono text-label text-ink-muted">
                {availableSkills.length} found
              </span>
            </div>
            <div className="flex items-stretch border border-rule-strong">
              <input
                id="skills-dir-input"
                type="text"
                value={draftSkillsDir}
                onChange={(e) => setDraftSkillsDir(e.target.value)}
                placeholder="~/.agents/skills"
                className="flex-1 min-w-0 px-3 py-2 bg-surface text-ink placeholder:text-ink-muted font-mono text-caption focus-visible:outline-none"
              />
              <button
                type="button"
                disabled={!tauriAvailable}
                onClick={() => void handleBrowseSkillsDir()}
                className="px-3 border-l border-rule-strong bg-surface text-ink theme-label enabled:hover:bg-ink enabled:hover:text-accent-ink theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
              >
                PICK
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => void handleSaveSkillsDir()}
                className="py-2 px-3 border border-ink bg-ink text-accent-ink theme-label hover:bg-accent hover:border-accent theme-interactive"
              >
                SAVE & SCAN
              </button>
              <button
                type="button"
                onClick={() => void handleResetSkillsDir()}
                className="py-2 px-3 border border-rule-strong bg-surface text-ink theme-label hover:border-ink hover:bg-ink hover:text-accent-ink theme-interactive"
              >
                DEFAULT
              </button>
            </div>
          </div>

          {/* Claude CLI Executable */}
          <div className="py-6 flex flex-col gap-3">
            <div className="theme-label text-ink-muted">CLAUDE CLI EXECUTABLE</div>
            <div className="font-mono text-caption break-all py-2.5 px-3 border-t border-b border-rule bg-surface-subtle text-ink">
              {claudePathInfo?.path ?? (tauriAvailable ? "(Not found)" : "(Mock Claude active)")}
            </div>
            <div className="flex items-stretch border border-rule-strong">
              <input
                id="custom-claude-path-vogue"
                type="text"
                value={draftClaudePath}
                disabled={!tauriAvailable}
                onChange={(e) => setDraftClaudePath(e.target.value)}
                placeholder="/opt/homebrew/bin/claude"
                className="flex-1 min-w-0 px-3 py-2 bg-surface text-ink placeholder:text-ink-muted disabled:bg-surface-subtle disabled:text-ink-muted font-mono text-caption focus-visible:outline-none"
              />
              <button
                type="button"
                disabled={!tauriAvailable}
                onClick={() => void handleBrowseClaudeBinary()}
                className="px-3 border-l border-rule-strong bg-surface text-ink theme-label enabled:hover:bg-ink enabled:hover:text-accent-ink theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
              >
                PICK
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={!tauriAvailable || savingClaude}
                onClick={() => void handleSaveClaude()}
                className="py-2 px-3 border border-ink bg-ink text-accent-ink theme-label enabled:hover:bg-accent enabled:hover:border-accent theme-interactive disabled:border-rule disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
              >
                {savingClaude ? "SAVING…" : "SAVE"}
              </button>
              <button
                type="button"
                disabled={!tauriAvailable || savingClaude}
                onClick={() => void handleResetClaude()}
                className="py-2 px-3 border border-rule-strong bg-surface text-ink theme-label enabled:hover:border-ink enabled:hover:bg-ink enabled:hover:text-accent-ink theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
              >
                RESET AUTO
              </button>
            </div>
          </div>

          {/* Workflow Executors & Auto-Commit */}
          <ExecutorSettingsSection />

          {piPathInfo?.mergedPath && (
            <div className="pt-6 flex flex-col gap-2">
              <div className="theme-label text-ink-muted">MERGED LOGIN PATH</div>
              <div className="font-mono text-label break-all max-h-40 overflow-y-auto py-2.5 px-3 border-t border-b border-rule bg-surface-subtle text-ink-soft">
                {piPathInfo.mergedPath.split(":").join("\n")}
              </div>
            </div>
          )}
        </div>
      </aside>
    );
  }

  // =========================================================================
  // Bauhaus 1923 Settings Drawer (Preserved via Semantic Tokens)
  // =========================================================================
  return (
    <aside
      aria-label="Pi executable settings"
      className="w-full sm:w-[360px] lg:w-[380px] max-w-full shrink-0 h-full bg-surface-subtle border-l-2 border-rule-strong flex flex-col overflow-hidden z-30"
    >
      {/* Header */}
      <div className="bg-ink text-accent-ink px-4 py-3 flex items-center justify-between border-b-2 border-rule-strong">
        <h2 className="theme-heading text-h2 m-0">SETTINGS · PI PATH</h2>
        <button
          type="button"
          onClick={() => setSettingsOpen(false)}
          className="px-2 py-0.5 bg-surface-elevated text-ink theme-label hover:bg-status-error hover:text-status-error-ink theme-interactive"
        >
          CLOSE ×
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
        {/* Theme Switcher — 3 Options with Color Swatch Previews */}
        <div className="border-2 border-rule-strong p-3 bg-surface-elevated flex flex-col gap-2">
          <div className="theme-label text-ink-soft">APPEARANCE · THEME</div>
          <div className="flex flex-col gap-2">
            {THEME_OPTIONS.map((opt) => {
              const active = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void setTheme(opt.id)}
                  className={`py-2 px-2.5 border-2 border-rule-strong theme-label theme-interactive flex items-center justify-between gap-2 text-left ${
                    active
                      ? "bg-accent text-accent-ink"
                      : "bg-surface text-ink hover:bg-ink hover:text-accent-ink"
                  }`}
                >
                  <span className="truncate">{opt.title}</span>
                  <ThemeSwatchStrip swatches={opt.swatches} label={opt.title} />
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-2 border-rule-strong p-3 bg-surface-elevated">
          <div className="theme-label text-ink-soft mb-1">ACTIVE TRANSPORT</div>
          <div className="flex items-center gap-2">
            <span
              className={`px-2 py-0.5 border border-rule theme-label ${
                transportMode === "mock"
                  ? "bg-status-running text-status-running-ink"
                  : "bg-status-success text-status-success-ink"
              }`}
            >
              {transportMode.toUpperCase()}
            </span>
            <span className="font-mono text-caption text-ink-soft">
              {tauriAvailable ? "macOS Tauri Host" : "Browser Preview"}
            </span>
          </div>
        </div>

        <div className="border-2 border-rule-strong p-3 bg-surface-elevated flex flex-col gap-1.5">
          <div className="theme-label text-ink-soft">RESOLVED PI EXECUTABLE</div>
          <div className="font-mono text-caption break-all p-2 border border-rule bg-surface-subtle text-ink">
            {piPathInfo?.path ?? (tauriAvailable ? "(Not found)" : "(Mock transport active)")}
          </div>
        </div>

        <div className="border-2 border-rule-strong p-3 bg-surface-elevated flex flex-col gap-2">
          <label htmlFor="custom-pi-path" className="theme-label text-ink-soft">
            CUSTOM PI PATH OVERRIDE
          </label>
          <div className="flex items-stretch">
            <input
              id="custom-pi-path"
              type="text"
              value={draftPath}
              disabled={!tauriAvailable}
              onChange={(e) => setDraftPath(e.target.value)}
              placeholder="/opt/homebrew/bin/pi"
              className="flex-1 min-w-0 px-2.5 py-2 border-2 border-rule-strong bg-surface-elevated text-ink placeholder:text-ink-muted disabled:bg-surface-subtle disabled:text-ink-muted font-mono text-caption focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            />
            <button
              type="button"
              disabled={!tauriAvailable}
              onClick={() => void handleBrowseBinary()}
              className="px-2.5 border-y-2 border-r-2 border-rule-strong bg-surface text-ink theme-label enabled:hover:bg-ink enabled:hover:text-accent-ink theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
            >
              PICK
            </button>
          </div>
          <p className="text-caption text-ink-soft leading-snug">
            Saved via <span className="font-mono text-ink">tauri-plugin-store</span>. Leave blank to
            auto-discover from login shell <span className="font-mono text-ink">$PATH</span> + Homebrew +
            nvm/volta.
          </p>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={!tauriAvailable || saving}
              onClick={() => void handleSave()}
              className="py-2 px-3 border-2 border-rule-strong bg-accent text-accent-ink theme-label enabled:hover:bg-ink enabled:hover:text-accent-ink theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
            >
              {saving ? "SAVING…" : "SAVE & APPLY"}
            </button>
            <button
              type="button"
              disabled={!tauriAvailable || saving}
              onClick={() => void handleReset()}
              className="py-2 px-3 border-2 border-rule-strong bg-surface text-ink theme-label enabled:hover:bg-ink enabled:hover:text-accent-ink theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
            >
              RESET AUTO
            </button>
          </div>
        </div>

        {/* Skills Directory */}
        <div className="border-2 border-rule-strong p-3 bg-surface-elevated flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="skills-dir-input-bauhaus" className="theme-label text-ink-soft">
              SKILLS DIRECTORY
            </label>
            <span className="font-mono text-label text-ink-muted">
              {availableSkills.length} found
            </span>
          </div>
          <div className="flex items-stretch">
            <input
              id="skills-dir-input-bauhaus"
              type="text"
              value={draftSkillsDir}
              onChange={(e) => setDraftSkillsDir(e.target.value)}
              placeholder="~/.agents/skills"
              className="flex-1 min-w-0 px-2.5 py-2 border-2 border-rule-strong bg-surface-elevated text-ink placeholder:text-ink-muted font-mono text-caption focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            />
            <button
              type="button"
              disabled={!tauriAvailable}
              onClick={() => void handleBrowseSkillsDir()}
              className="px-2.5 border-y-2 border-r-2 border-rule-strong bg-surface text-ink theme-label enabled:hover:bg-ink enabled:hover:text-accent-ink theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
            >
              PICK
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => void handleSaveSkillsDir()}
              className="py-2 px-3 border-2 border-rule-strong bg-accent text-accent-ink theme-label hover:bg-ink hover:text-accent-ink theme-interactive"
            >
              SAVE & SCAN
            </button>
            <button
              type="button"
              onClick={() => void handleResetSkillsDir()}
              className="py-2 px-3 border-2 border-rule-strong bg-surface text-ink theme-label hover:bg-ink hover:text-accent-ink theme-interactive"
            >
              DEFAULT
            </button>
          </div>
        </div>

        {/* Claude CLI Executable */}
        <div className="border-2 border-rule-strong p-3 bg-surface-elevated flex flex-col gap-2">
          <div className="theme-label text-ink-soft">CLAUDE CLI EXECUTABLE</div>
          <div className="font-mono text-caption break-all p-2 border border-rule bg-surface-subtle text-ink">
            {claudePathInfo?.path ?? (tauriAvailable ? "(Not found)" : "(Mock Claude active)")}
          </div>
          <div className="flex items-stretch">
            <input
              id="custom-claude-path-bauhaus"
              type="text"
              value={draftClaudePath}
              disabled={!tauriAvailable}
              onChange={(e) => setDraftClaudePath(e.target.value)}
              placeholder="/opt/homebrew/bin/claude"
              className="flex-1 min-w-0 px-2.5 py-2 border-2 border-rule-strong bg-surface-elevated text-ink placeholder:text-ink-muted disabled:bg-surface-subtle disabled:text-ink-muted font-mono text-caption focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            />
            <button
              type="button"
              disabled={!tauriAvailable}
              onClick={() => void handleBrowseClaudeBinary()}
              className="px-2.5 border-y-2 border-r-2 border-rule-strong bg-surface text-ink theme-label enabled:hover:bg-ink enabled:hover:text-accent-ink theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
            >
              PICK
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={!tauriAvailable || savingClaude}
              onClick={() => void handleSaveClaude()}
              className="py-2 px-3 border-2 border-rule-strong bg-accent text-accent-ink theme-label enabled:hover:bg-ink enabled:hover:text-accent-ink theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
            >
              {savingClaude ? "SAVING…" : "SAVE"}
            </button>
            <button
              type="button"
              disabled={!tauriAvailable || savingClaude}
              onClick={() => void handleResetClaude()}
              className="py-2 px-3 border-2 border-rule-strong bg-surface text-ink theme-label enabled:hover:bg-ink enabled:hover:text-accent-ink theme-interactive disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed"
            >
              RESET AUTO
            </button>
          </div>
        </div>

        {/* Workflow Executors & Auto-Commit */}
        <ExecutorSettingsSection />

        {piPathInfo?.mergedPath && (
          <div className="border-2 border-rule-strong p-3 bg-surface-elevated flex flex-col gap-1.5">
            <div className="theme-label text-ink-soft">MERGED LOGIN PATH</div>
            <div className="font-mono text-label break-all max-h-40 overflow-y-auto p-2 border border-rule bg-surface-subtle text-ink-soft">
              {piPathInfo.mergedPath.split(":").join("\n")}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
