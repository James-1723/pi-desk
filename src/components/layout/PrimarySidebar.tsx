import { useLayoutStore } from "../../store/useLayoutStore";
import { ExplorerPanel } from "../explorer/ExplorerPanel";
import { Sidebar } from "../sidebar/Sidebar";

export function PrimarySidebar() {
  const primarySidebarView = useLayoutStore((s) => s.primarySidebarView);

  return (
    <div className="w-full h-full flex flex-col overflow-hidden">
      {primarySidebarView === "explorer" ? <ExplorerPanel /> : <Sidebar embedded />}
    </div>
  );
}
