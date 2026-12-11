import { useEffect, useRef } from "react";
import {
  attachTerminalToContainer,
  detachTerminalFromContainer,
  fitTerminalInstance,
  focusTerminalInstance,
} from "../../terminal/terminalRegistry";

interface TerminalViewportProps {
  tabId: string;
  visible: boolean;
  focusRequestSeq: number;
}

export function TerminalViewport({
  tabId,
  visible,
  focusRequestSeq,
}: TerminalViewportProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    attachTerminalToContainer(tabId, el);

    let rafId: number | null = null;
    const scheduleFit = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        fitTerminalInstance(tabId);
      });
    };

    if (visible) {
      scheduleFit();
    }

    const observer = new ResizeObserver(() => {
      if (visible) {
        scheduleFit();
      }
    });
    observer.observe(el);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      observer.disconnect();
      detachTerminalFromContainer(tabId);
    };
  }, [tabId, visible]);

  useEffect(() => {
    if (!visible) return;
    const rafId = window.requestAnimationFrame(() => {
      fitTerminalInstance(tabId);
      focusTerminalInstance(tabId);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [tabId, visible, focusRequestSeq]);

  return (
    <div
      ref={containerRef}
      onClick={() => focusTerminalInstance(tabId)}
      className="h-full w-full overflow-hidden bg-terminal-bg px-3 py-2 cursor-text"
    />
  );
}
