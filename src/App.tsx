import { useEffect, useRef } from "react";
import { ChatStream } from "./components/chat/ChatStream";
import { PiNotFoundView } from "./components/common/PiNotFoundView";
import { ProcessExitBanner } from "./components/common/ProcessExitBanner";
import { SettingsPanel } from "./components/common/SettingsPanel";
import { StderrLogDrawer } from "./components/common/StderrLogDrawer";
import { HeaderBar } from "./components/header/HeaderBar";
import { PromptInput } from "./components/input/PromptInput";
import { Sidebar } from "./components/sidebar/Sidebar";
import { usePiStore } from "./store/usePiStore";

export default function App() {
  const bootstrap = usePiStore((s) => s.bootstrap);
  const piNotFound = usePiStore((s) => s.piNotFound);
  const isStreaming = usePiStore((s) => s.isStreaming);
  const settingsOpen = usePiStore((s) => s.settingsOpen);
  const abort = usePiStore((s) => s.abort);
  const newSession = usePiStore((s) => s.newSession);
  const setSettingsOpen = usePiStore((s) => s.setSettingsOpen);

  const pickDirectoryRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Global macOS keyboard shortcuts:
  // ⌘. or Esc -> abort active run (or close settings)
  // ⌘N -> new session
  // ⌘O -> switch working directory
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey && e.key === ".") || e.key === "Escape") {
        if (isStreaming) {
          e.preventDefault();
          void abort();
          return;
        }
        if (e.key === "Escape" && settingsOpen) {
          e.preventDefault();
          setSettingsOpen(false);
          return;
        }
      }

      if (e.metaKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        if (!isStreaming) {
          void newSession();
        }
        return;
      }

      if (e.metaKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        void pickDirectoryRef.current?.();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [abort, isStreaming, newSession, settingsOpen, setSettingsOpen]);

  return (
    <div className="h-screen w-screen flex flex-col bg-surface text-ink overflow-hidden">
      {/* Top Telemetry Header Bar (draggable, traffic-light inset) */}
      <HeaderBar onPickDirectoryRef={pickDirectoryRef} />

      {/* Asymmetric Modular Grid Workspace */}
      <div className="flex-1 min-h-0 flex items-stretch overflow-hidden">
        {/* Left Session & Branch Tree Sidebar */}
        <Sidebar />

        {/* Central Stream + Prompt Column */}
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden bg-surface">
          <ProcessExitBanner />

          {piNotFound ? (
            <PiNotFoundView />
          ) : (
            <>
              <ChatStream />
              <PromptInput />
            </>
          )}

          <StderrLogDrawer />
        </main>

        {/* Solid Docked Settings Drawer (no translucent backdrop) */}
        <SettingsPanel />
      </div>
    </div>
  );
}
