import type { Socket } from "socket.io";
import type { SecSnapshot, SecRefusal } from "../src/lib/moex-seconds";
interface ArchiveProvider { unsubscribeInstrument(s: Socket, key: string): void }
interface LiveProvider { subscribe(s: Socket, ticker: unknown): Promise<SecSnapshot | SecRefusal> }
/** Live seconds MUST use the trade stream, never the batched ALGOPACK REST tape.
 * ALGOPACK remains available to the independent archive/history path. */
export async function subscribeSeconds(socket: Socket, ticker: unknown, access: { ap: string; broker: boolean }, archive: ArchiveProvider, live: LiveProvider): Promise<SecSnapshot | SecRefusal> {
  if (!access.broker) return { ok: false, reason: "token" };
  const result = await live.subscribe(socket, ticker);
  if (!result.ok) return result;
  archive.unsubscribeInstrument(socket, result.key);
  return { ...result, source: "tinkoff", fallback: false };
}
