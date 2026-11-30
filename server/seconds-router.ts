import type { Socket } from "socket.io";
import type { SecSnapshot, SecRefusal } from "../src/lib/moex-seconds";
interface Primary { subscribe(s: Socket, ticker: unknown, key: string): Promise<SecSnapshot | SecRefusal>; unsubscribeInstrument(s: Socket, key: string): void }
interface Backup { subscribe(s: Socket, ticker: unknown): Promise<SecSnapshot | SecRefusal>; unsubscribe(s: Socket, key: unknown): void }
/** Provider changes have separate rooms/books; never ingest broker trades into the ALGOPACK journal. */
export async function subscribeSeconds(socket: Socket, ticker: unknown, access: { ap: string; broker: boolean }, primary: Primary, backup: Backup): Promise<SecSnapshot | SecRefusal> {
  if (access.ap) {
    const result = await primary.subscribe(socket, ticker, access.ap);
    if (result.ok) { if (result.instrumentKey) backup.unsubscribe(socket, result.instrumentKey); return result; }
    if (!access.broker || result.reason === "off" || result.reason === "unsupported" || result.reason === "unknown" || result.reason === "limit") return result;
  }
  if (!access.broker) return { ok: false, reason: "token" };
  const result = await backup.subscribe(socket, ticker);
  if (!result.ok) return result;
  primary.unsubscribeInstrument(socket, result.key);
  return { ...result, source: "tinkoff", fallback: !!access.ap };
}
