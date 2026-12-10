import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { isTauriRuntime } from "../../pi/transport";
import { usePiStore } from "../../store/usePiStore";

/**
 * Solid Bauhaus docked Settings drawer (NO translucent overlay/backdrop).
 * Allows inspecting resolved `pi` binary path and overriding it via tauri-plugin-store.
 */
export function SettingsPanel() {
  const settingsOpen = usePiStore((s) => s.settingsOpen);
  const piPathInfo = usePiStore((s) => s.piPathInfo);
  const transportMode = usePiStore((s) => s.transportMode);
  const tauriAvailable = usePiStore((s) => s.tauriAvailable);
  const setSettingsOpen = usePiStore((s) => s.setSettingsOpen);
  const setCustomPiPath = usePiStore((s) => s.setCustomPiPath);

  const [draftPath, setDraftPath] = useState(piPathInfo?.customPath ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraftPath(piPathInfo?.customPath ?? "");
  }, [piPathInfo?.customPath, settingsOpen]);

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

  return (
    <aside
      aria-label="Pi executable settings"
      className="w-full sm:w-[360px] lg:w-[380px] max-w-full shrink-0 h-full bg-surface border-l-2 border-line-strong flex flex-col overflow-hidden z-30"
    >
      {/* Header */}
      <div className="bg-jet text-accent-ink px-4 py-3 flex items-center justify-between border-b-2 border-line-strong">
        <h2 className="bauhaus-heading text-h2 m-0">SETTINGS · PI PATH</h2>
        <button
          type="button"
          onClick={() => setSettingsOpen(false)}
          className="px-2 py-0.5 bg-elevated text-jet bauhaus-label text-label hover:bg-red hover:text-accent-ink bauhaus-interactive"
        >
          CLOSE ×
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
        <div className="border-2 border-line-strong p-3 bg-elevated">
          <div className="bauhaus-label text-label text-ink-soft mb-1">ACTIVE TRANSPORT</div>
          <div className="flex items-center gap-2">
            <span
              className={`px-2 py-0.5 border border-line bauhaus-label text-label ${
                transportMode === "mock" ? "bg-yellow text-jet" : "bg-blue text-accent-ink"
              }`}
            >
              {transportMode.toUpperCase()}
            </span>
            <span className="font-mono text-caption text-ink-soft">
              {tauriAvailable ? "macOS Tauri Host" : "Browser Preview"}
            </span>
          </div>
        </div>

        <div className="border-2 border-line-strong p-3 bg-elevated flex flex-col gap-1.5">
          <div className="bauhaus-label text-label text-ink-soft">RESOLVED PI EXECUTABLE</div>
          <div className="font-mono text-caption break-all p-2 border border-line bg-surface text-jet">
            {piPathInfo?.path ?? (tauriAvailable ? "(Not found)" : "(Mock transport active)")}
          </div>
        </div>

        <div className="border-2 border-line-strong p-3 bg-elevated flex flex-col gap-2">
          <label htmlFor="custom-pi-path" className="bauhaus-label text-label text-ink-soft">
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
              className="flex-1 min-w-0 px-2.5 py-2 border-2 border-line-strong bg-elevated text-jet placeholder:text-ink-muted disabled:bg-surface disabled:text-ink-muted font-mono text-caption focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue"
            />
            <button
              type="button"
              disabled={!tauriAvailable}
              onClick={() => void handleBrowseBinary()}
              className="px-2.5 border-y-2 border-r-2 border-line-strong bg-paper text-jet bauhaus-label text-label enabled:hover:bg-jet enabled:hover:text-accent-ink bauhaus-interactive disabled:bg-surface disabled:text-ink-muted disabled:cursor-not-allowed"
            >
              PICK
            </button>
          </div>
          <p className="text-caption text-ink-soft leading-snug">
            Saved via <span className="font-mono text-jet">tauri-plugin-store</span>. Leave blank to
            auto-discover from login shell <span className="font-mono text-jet">$PATH</span> + Homebrew +
            nvm/volta.
          </p>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={!tauriAvailable || saving}
              onClick={() => void handleSave()}
              className="py-2 px-3 border-2 border-line-strong bg-blue text-accent-ink bauhaus-label text-label enabled:hover:bg-jet enabled:hover:text-accent-ink bauhaus-interactive disabled:bg-surface disabled:text-ink-muted disabled:cursor-not-allowed"
            >
              {saving ? "SAVING…" : "SAVE & APPLY"}
            </button>
            <button
              type="button"
              disabled={!tauriAvailable || saving}
              onClick={() => void handleReset()}
              className="py-2 px-3 border-2 border-line-strong bg-paper text-jet bauhaus-label text-label enabled:hover:bg-jet enabled:hover:text-accent-ink bauhaus-interactive disabled:bg-surface disabled:text-ink-muted disabled:cursor-not-allowed"
            >
              RESET AUTO
            </button>
          </div>
        </div>

        {piPathInfo?.mergedPath && (
          <div className="border-2 border-line-strong p-3 bg-elevated flex flex-col gap-1.5">
            <div className="bauhaus-label text-label text-ink-soft">MERGED LOGIN PATH</div>
            <div className="font-mono text-label break-all max-h-40 overflow-y-auto p-2 border border-line bg-surface text-ink-soft">
              {piPathInfo.mergedPath.split(":").join("\n")}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
