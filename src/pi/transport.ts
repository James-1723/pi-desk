import type {
  PiExitPayload,
  PiParseErrorPayload,
  PiRpcWireRecord,
  RpcCommand,
  RpcExtensionUIResponse,
} from "./protocol";

export type TransportMode = "tauri" | "mock";

export interface TransportConnectOptions {
  selectedSkills?: string[] | null;
}

export interface PiTransport {
  readonly kind: TransportMode;
  connect(cwd: string, options?: TransportConnectOptions): Promise<void>;
  send(cmd: RpcCommand | RpcExtensionUIResponse): Promise<void>;
  onEvent(cb: (event: PiRpcWireRecord) => void): () => void;
  onStderr(cb: (line: string) => void): () => void;
  onExit?(cb: (payload: PiExitPayload) => void): () => void;
  onParseError?(cb: (payload: PiParseErrorPayload) => void): () => void;
  disconnect(): Promise<void>;
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in window &&
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__)
  );
}
