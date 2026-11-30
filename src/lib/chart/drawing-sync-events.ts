import type { Channel } from "./account-sync";
import { KIND_DRAWINGS } from "./sync-logic";
import { USERDATA_CHANGED } from "../userdata-events";

interface SyncSocket {
  connected: boolean;
  on(event: string, listener: (payload?: unknown) => void): unknown;
  off(event: string, listener: (payload?: unknown) => void): unknown;
}

/** Each visible chart re-reads only its symbol after a committed local/mirrored
 * edit. Reconnect heals missed hints without adding a polling loop. */
export function listenDrawingSync(socket: SyncSocket, channel: Pick<Channel, "recheck">, key: string): () => void {
  const changed = (payload?: unknown) => {
    if (!payload || typeof payload !== "object") return;
    const event = payload as { kind?: unknown; key?: unknown };
    if (event.kind === KIND_DRAWINGS && event.key === key) channel.recheck(true);
  };
  const connected = () => channel.recheck(true);
  socket.on(USERDATA_CHANGED, changed);
  socket.on("connect", connected);
  // start() already performs the initial read. Only later reconnects need it.
  return () => {
    socket.off(USERDATA_CHANGED, changed);
    socket.off("connect", connected);
  };
}
