import { useEffect, useRef } from "react";
import { Group, Panel, usePanelRef, type Layout, type LayoutChangedMeta } from "react-resizable-panels";
import { ChatStream } from "./components/chat/ChatStream";
import { PiNotFoundView } from "./components/common/PiNotFoundView";
import { ProcessExitBanner } from "./components/common/ProcessExitBanner";
import { SettingsPanel } from "./components/common/SettingsPanel";
import { FilePreviewPane } from "./components/explorer/FilePreviewPane";
import { WorkspaceTabBar } from "./components/explorer/WorkspaceTabBar";
import { HeaderBar } from "./components/header/HeaderBar";
import { PromptInput } from "./components/input/PromptInput";
import { ActivityBar } from "./components/layout/ActivityBar";
import { BottomPanel } from "./components/layout/BottomPanel";
import { PanelResizeHandle } from "./components/layout/PanelResizeHandle";
import { PrimarySidebar } from "./components/layout/PrimarySidebar";
import { SecondarySidebar } from "./components/layout/SecondarySidebar";
import { SessionPreviewPane } from "./components/sessions/SessionPreviewPane";
import { isTauriRuntime } from "./pi/transport";
import { useExplorerStore } from "./store/useExplorerStore";
import { LAYOUT_BOUNDS, useLayoutStore } from "./store/useLayoutStore";
import { usePiStore } from "./store/usePiStore";
import { useSessionHistoryStore } from "./store/useSessionHistoryStore";
import { useTerminalStore } from "./store/useTerminalStore";
import { useWorkflowStore } from "./store/useWorkflowStore";

function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return true;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

export default function App() {
  const bootstrap = usePiStore((s) => s.bootstrap);
  const cwd = usePiStore((s) => s.cwd);
  const transportMode = usePiStore((s) => s.transportMode);
  const piNotFound = usePiStore((s) => s.piNotFound);
  const isStreaming = usePiStore((s) => s.isStreaming);
  const settingsOpen = usePiStore((s) => s.settingsOpen);
  const abort = usePiStore((s) => s.abort);
  const newSession = usePiStore((s) => s.newSession);
  const setSettingsOpen = usePiStore((s) => s.setSettingsOpen);

  const syncWorkspace = useExplorerStore((s) => s.syncWorkspace);
  const openTabs = useExplorerStore((s) => s.openTabs);
  const activeCenterTab = useExplorerStore((s) => s.activeCenterTab);
  const activeFileTab =
    activeCenterTab === "chat"
      ? null
      : (openTabs.find((t) => t.path === activeCenterTab) ?? null);

  const syncSessions = useSessionHistoryStore((s) => s.syncWorkspace);
  const syncWorkflow = useWorkflowStore((s) => s.syncWorkspace);
  const isReviewingHistory = useSessionHistoryStore((s) =>
    Boolean(s.previewPath || s.previewSession || s.previewLoading || s.previewError)
  );
  const clearPreview = useSessionHistoryStore((s) => s.clearPreview);

  const primarySidebarOpen = useLayoutStore((s) => s.primarySidebarOpen);
  const primarySidebarWidth = useLayoutStore((s) => s.primarySidebarWidth);
  const bottomPanelOpen = useLayoutStore((s) => s.bottomPanelOpen);
  const bottomPanelHeight = useLayoutStore((s) => s.bottomPanelHeight);
  const secondarySidebarOpen = useLayoutStore((s) => s.secondarySidebarOpen);
  const secondarySidebarWidth = useLayoutStore((s) => s.secondarySidebarWidth);
  const setPrimarySidebarWidth = useLayoutStore((s) => s.setPrimarySidebarWidth);
  const setBottomPanelHeight = useLayoutStore((s) => s.setBottomPanelHeight);
  const setSecondarySidebarWidth = useLayoutStore((s) => s.setSecondarySidebarWidth);

  const primaryPanelRef = usePanelRef();
  const secondaryPanelRef = usePanelRef();
  const bottomPanelRef = usePanelRef();
  const pickDirectoryRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (cwd) {
      void syncWorkspace(cwd);
    }
  }, [cwd, syncWorkspace]);

  useEffect(() => {
    if (cwd) {
      void syncSessions(cwd);
    }
  }, [cwd, transportMode, syncSessions]);

  useEffect(() => {
    if (cwd) {
      void syncWorkflow(cwd);
    }
  }, [cwd, transportMode, syncWorkflow]);

  useEffect(() => {
    const onBeforeUnload = () => {
      void useTerminalStore.getState().disposeAll();
      void useWorkflowStore.getState().cancelActiveOperation();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  // Global keyboard shortcuts:
  // Existing:
  //   ⌘. or Esc -> abort active run (or close settings / historical review)
  //   ⌘N -> new session
  //   ⌘O -> switch working directory
  // Workspace layout (browser / Mock mode; Tauri desktop uses native View menu accelerators):
  //   ⌘B -> toggle Primary Sidebar
  //   ⌘J -> toggle Bottom Panel
  //   ⌘⌥B -> toggle Secondary Sidebar (Plan)
  //   ⌘⇧E -> open Explorer
  //   Ctrl+` -> toggle & focus Terminal tab
  //   ⌘L -> toggle & focus Log tab
  //   ⌘, -> toggle Settings
  useEffect(() => {
    const isMac = isMacPlatform();
    const hasNativeMenu = isTauriRuntime();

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
        if (e.key === "Escape" && isReviewingHistory) {
          const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
          if (activeTag !== "INPUT" && activeTag !== "TEXTAREA") {
            e.preventDefault();
            clearPreview();
            return;
          }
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
        return;
      }

      // Skip menu-bound shortcuts inside Tauri to prevent double-firing with native menu accelerators
      if (hasNativeMenu) return;

      const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      const key = e.key.toLowerCase();
      const layout = useLayoutStore.getState();

      // Ctrl+` -> toggle & focus Terminal tab
      if (
        e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        (e.key === "`" || e.code === "Backquote")
      ) {
        e.preventDefault();
        layout.toggleBottomPanelTab("terminal");
        const nextLayout = useLayoutStore.getState();
        if (nextLayout.bottomPanelOpen && nextLayout.bottomPanelTab === "terminal") {
          useTerminalStore.getState().requestFocus();
        }
        return;
      }

      if (!mod) return;

      // ⌘⌥B -> toggle Secondary Sidebar (check e.code because macOS Option+B produces "∫")
      if (e.altKey && !e.shiftKey && (key === "b" || e.code === "KeyB")) {
        e.preventDefault();
        layout.toggleSecondarySidebar();
        return;
      }

      // ⌘⇧E -> open Explorer
      if (e.shiftKey && !e.altKey && (key === "e" || e.code === "KeyE")) {
        e.preventDefault();
        layout.openExplorer();
        return;
      }

      if (e.shiftKey || e.altKey) return;

      if (key === "b" || e.code === "KeyB") {
        e.preventDefault();
        layout.togglePrimarySidebar();
        return;
      }

      if (key === "j" || e.code === "KeyJ") {
        e.preventDefault();
        layout.toggleBottomPanel();
        return;
      }

      if (key === "l" || e.code === "KeyL") {
        e.preventDefault();
        layout.toggleBottomPanelTab("log");
        return;
      }

      if (e.key === ",") {
        e.preventDefault();
        setSettingsOpen(!settingsOpen);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    abort,
    clearPreview,
    isReviewingHistory,
    isStreaming,
    newSession,
    settingsOpen,
    setSettingsOpen,
  ]);

  const handleHorizontalLayoutChanged = (_layout: Layout, meta: LayoutChangedMeta) => {
    if (!meta.isUserInteraction) return;
    const primarySize = primaryPanelRef.current?.getSize();
    if (primarySize && primarySize.inPixels > 0) {
      setPrimarySidebarWidth(primarySize.inPixels);
    }
    const secondarySize = secondaryPanelRef.current?.getSize();
    if (secondarySize && secondarySize.inPixels > 0) {
      setSecondarySidebarWidth(secondarySize.inPixels);
    }
  };

  const handleVerticalLayoutChanged = (_layout: Layout, meta: LayoutChangedMeta) => {
    if (!meta.isUserInteraction) return;
    const bottomSize = bottomPanelRef.current?.getSize();
    if (bottomSize && bottomSize.inPixels > 0) {
      setBottomPanelHeight(bottomSize.inPixels);
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-surface text-ink overflow-hidden">
      {/* Top Telemetry Header Bar (draggable, traffic-light inset) */}
      <HeaderBar onPickDirectoryRef={pickDirectoryRef} />

      {/* VS Code-style Resizable Workspace Shell */}
      <div className="flex-1 min-h-0 flex items-stretch overflow-hidden">
        {/* Far-left Activity Bar */}
        <ActivityBar />

        {/* Resizable Horizontal Panel Group: Primary Sidebar | Center Workspace | Secondary Sidebar */}
        <Group
          id="luther-workspace-horizontal"
          orientation="horizontal"
          onLayoutChanged={handleHorizontalLayoutChanged}
          className="flex-1 min-w-0 h-full overflow-hidden"
        >
          {primarySidebarOpen && (
            <>
              <Panel
                id="primary-sidebar"
                panelRef={primaryPanelRef}
                defaultSize={primarySidebarWidth}
                minSize={LAYOUT_BOUNDS.primarySidebar.min}
                maxSize={LAYOUT_BOUNDS.primarySidebar.max}
                groupResizeBehavior="preserve-pixel-size"
                className="min-w-0 h-full overflow-hidden"
              >
                <PrimarySidebar />
              </Panel>
              <PanelResizeHandle
                id="primary-splitter"
                orientation="horizontal"
                ariaLabel="Resize primary sidebar"
              />
            </>
          )}

          {/* Center Column: Chat Stream + Optional Resizable Bottom Panel */}
          <Panel
            id="center-workspace"
            minSize={320}
            groupResizeBehavior="preserve-relative-size"
            className="min-w-0 h-full overflow-hidden"
          >
            <Group
              id="luther-workspace-vertical"
              orientation="vertical"
              onLayoutChanged={handleVerticalLayoutChanged}
              className="w-full h-full overflow-hidden"
            >
              <Panel
                id="chat-main"
                minSize={200}
                groupResizeBehavior="preserve-relative-size"
                className="min-h-0 w-full overflow-hidden"
              >
                <main className="h-full w-full flex flex-col overflow-hidden bg-surface">
                  <WorkspaceTabBar />
                  <ProcessExitBanner />

                  {activeFileTab && <FilePreviewPane tab={activeFileTab} />}
                  {!activeFileTab && isReviewingHistory && <SessionPreviewPane />}

                  <div
                    className={
                      activeFileTab || isReviewingHistory
                        ? "hidden"
                        : "flex-1 min-h-0 flex flex-col overflow-hidden"
                    }
                  >
                    {piNotFound ? (
                      <PiNotFoundView />
                    ) : (
                      <>
                        <ChatStream />
                        <PromptInput />
                      </>
                    )}
                  </div>
                </main>
              </Panel>

              {bottomPanelOpen && (
                <>
                  <PanelResizeHandle
                    id="bottom-splitter"
                    orientation="vertical"
                    ariaLabel="Resize bottom panel"
                  />
                  <Panel
                    id="bottom-panel"
                    panelRef={bottomPanelRef}
                    defaultSize={bottomPanelHeight}
                    minSize={LAYOUT_BOUNDS.bottomPanel.min}
                    maxSize={LAYOUT_BOUNDS.bottomPanel.max}
                    groupResizeBehavior="preserve-pixel-size"
                    className="min-h-0 w-full overflow-hidden"
                  >
                    <BottomPanel />
                  </Panel>
                </>
              )}
            </Group>
          </Panel>

          {secondarySidebarOpen && (
            <>
              <PanelResizeHandle
                id="secondary-splitter"
                orientation="horizontal"
                ariaLabel="Resize plan sidebar"
              />
              <Panel
                id="secondary-sidebar"
                panelRef={secondaryPanelRef}
                defaultSize={secondarySidebarWidth}
                minSize={LAYOUT_BOUNDS.secondarySidebar.min}
                maxSize={LAYOUT_BOUNDS.secondarySidebar.max}
                groupResizeBehavior="preserve-pixel-size"
                className="min-w-0 h-full overflow-hidden"
              >
                <SecondarySidebar />
              </Panel>
            </>
          )}
        </Group>

        {/* Solid Docked Settings Drawer (no translucent backdrop) */}
        <SettingsPanel />
      </div>
    </div>
  );
}
