import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  PiExitPayload,
  PiParseErrorPayload,
  PiRpcWireRecord,
  RpcCommand,
  RpcExtensionUIResponse,
} from "./protocol";
import type { PiTransport, TransportConnectOptions } from "./transport";

export class TauriTransport implements PiTransport {
  readonly kind = "tauri" as const;

  private eventListeners = new Set<(event: PiRpcWireRecord) => void>();
  private stderrListeners = new Set<(line: string) => void>();
  private exitListeners = new Set<(payload: PiExitPayload) => void>();
  private parseErrorListeners = new Set<(payload: PiParseErrorPayload) => void>();
  private unlisteners: UnlistenFn[] = [];
  private listenersAttached = false;

  private async ensureListeners(): Promise<void> {
    if (this.listenersAttached) return;
    this.listenersAttached = true;

    const [unRpc, unStderr, unExit, unParseErr] = await Promise.all([
      listen<PiRpcWireRecord>("pi-rpc-event", (ev) => {
        for (const cb of this.eventListeners) {
          cb(ev.payload);
        }
      }),
      listen<{ line: string }>("pi-stderr", (ev) => {
        for (const cb of this.stderrListeners) {
          cb(ev.payload.line);
        }
      }),
      listen<PiExitPayload>("pi-exit", (ev) => {
        for (const cb of this.exitListeners) {
          cb(ev.payload);
        }
      }),
      listen<PiParseErrorPayload>("pi-rpc-parse-error", (ev) => {
        for (const cb of this.parseErrorListeners) {
          cb(ev.payload);
        }
      }),
    ]);

    this.unlisteners = [unRpc, unStderr, unExit, unParseErr];
  }

  async connect(cwd: string, options?: TransportConnectOptions): Promise<void> {
    await this.ensureListeners();
    await invoke("start_pi", {
      cwd,
      selectedSkills: options?.selectedSkills ?? null,
    });
  }

  async send(cmd: RpcCommand | RpcExtensionUIResponse): Promise<void> {
    await invoke("send_pi_command", { cmdJson: JSON.stringify(cmd) });
  }

  onEvent(cb: (event: PiRpcWireRecord) => void): () => void {
    this.eventListeners.add(cb);
    return () => {
      this.eventListeners.delete(cb);
    };
  }

  onStderr(cb: (line: string) => void): () => void {
    this.stderrListeners.add(cb);
    return () => {
      this.stderrListeners.delete(cb);
    };
  }

  onExit(cb: (payload: PiExitPayload) => void): () => void {
    this.exitListeners.add(cb);
    return () => {
      this.exitListeners.delete(cb);
    };
  }

  onParseError(cb: (payload: PiParseErrorPayload) => void): () => void {
    this.parseErrorListeners.add(cb);
    return () => {
      this.parseErrorListeners.delete(cb);
    };
  }

  async disconnect(): Promise<void> {
    try {
      await invoke("stop_pi");
    } catch {
      // Ignore stop errors if process already exited
    }
    for (const unlisten of this.unlisteners) {
      unlisten();
    }
    this.unlisteners = [];
    this.listenersAttached = false;
  }
}
