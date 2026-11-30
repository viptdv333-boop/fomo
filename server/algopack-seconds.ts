import type { Server, Socket } from "socket.io";
import { getAlgopackRecorder, type AlgopackRecorder, TapeError } from "../src/lib/algopack-recorder";
import { resolveMoex, type MoexSecurity } from "../src/lib/moex-resolve";
import { exchangeDay, dayStart } from "../src/lib/seconds-archive";
import { keyId } from "../src/lib/data/moex-keys";
import { MOEX_STREAM_TICKER, moexSecondsOn, type SecSnapshot, type SecRefusal } from "../src/lib/moex-seconds";

interface Instrument {
  key: string; instrumentKey: string; sec: MoexSecurity; secret: string; recorder: AlgopackRecorder;
  sockets: Set<string>; failures: number; ready: Promise<void>; timer?: ReturnType<typeof setTimeout>; drop?: ReturnType<typeof setTimeout>; disposed: boolean;
}
const room = (key: string) => `seconds_${key}`;
export class AlgopackSeconds {
  private io: Server | null = null;
  private instruments = new Map<string, Instrument>();
  private bySocket = new Map<string, Set<string>>();
  constructor(private resolve = resolveMoex, private recorder = getAlgopackRecorder) {}
  attach(io: Server) { this.io = io; }
  get watched() { return this.instruments.size; }
  async subscribe(socket: Socket, ticker: unknown, secret: string): Promise<SecSnapshot | SecRefusal> {
    if (!moexSecondsOn()) return { ok: false, reason: "off" };
    if (!secret) return { ok: false, reason: "token" };
    if (typeof ticker !== "string" || !MOEX_STREAM_TICKER.test(ticker)) return { ok: false, reason: "unknown" };
    const sec = await this.resolve(ticker);
    if (!sec) return { ok: false, reason: "unknown" };
    if (sec.group === "index") return { ok: false, reason: "unsupported" };
    const instrumentKey = `${sec.secid}_${sec.classCode}`, key = `ap_${keyId(secret)}_${instrumentKey}`;
    const mine = this.bySocket.get(socket.id) ?? new Set<string>();
    if (!mine.has(key) && mine.size >= 3) return { ok: false, reason: "limit" };
    let inst = this.instruments.get(key);
    if (!inst) {
      if (this.instruments.size >= 100) return { ok: false, reason: "limit" };
      const recorder = this.recorder(sec, secret);
      inst = { key, instrumentKey, sec, secret, recorder, sockets: new Set(), failures: 0, ready: Promise.resolve(), disposed: false };
      this.instruments.set(key, inst);
      inst.ready = this.poll(inst);
      void inst.ready.catch(() => {});
    }
    if (inst.drop) { clearTimeout(inst.drop); inst.drop = undefined; }
    inst.sockets.add(socket.id); mine.add(key); this.bySocket.set(socket.id, mine);
    await socket.join(room(key));
    try {
      await inst.ready;
      if (inst.failures) throw new TapeError(inst.failures >= 3 ? "quota" : "error");
      if (!inst.sockets.has(socket.id) || !socket.connected) { this.unsubscribe(socket, key); return { ok: false, reason: "error" }; }
      const now = Date.now();
      return { ok: true, key, instrumentKey, source: "algopack", now, since: Math.max(dayStart(inst.recorder.day), Math.ceil((now - 3600000) / 1000) * 1000), last: inst.recorder.book.last?.t ?? 0, state: "live", bars: inst.recorder.book.wire() };
    } catch (e) {
      this.unsubscribe(socket, key);
      return { ok: false, reason: e instanceof TapeError ? e.reason : "error" };
    }
  }
  private async poll(inst: Instrument) {
    try {
      if (inst.recorder.day !== exchangeDay(Date.now())) inst.recorder = this.recorder(inst.sec, inst.secret);
      await inst.recorder.sync(); inst.failures = 0;
      if (inst.disposed) return;
      // OHLC snapshots are cumulative; replacing a second cannot double its volume.
      this.io?.to(room(inst.key)).emit("seconds_bars", { key: inst.key, source: "algopack", bars: inst.recorder.book.wire(Date.now() - 60000) });
      const last = inst.recorder.book.last;
      if (last) this.io?.to(room(inst.key)).emit("moex_quote", { key: inst.key, price: last.price, time: last.t });
      this.io?.to(room(inst.key)).emit("seconds_state", { key: inst.key, state: "live", source: "algopack" });
    } catch (e) {
      inst.failures++;
      this.io?.to(room(inst.key)).emit("seconds_state", { key: inst.key, state: "error", source: "algopack" });
      if (inst.failures === 1) throw e;
    } finally {
      if (!inst.disposed) {
        inst.timer = setTimeout(() => { inst.ready = this.poll(inst); void inst.ready.catch(() => {}); }, Math.min(60000, 2000 * 2 ** Math.min(inst.failures, 5)));
        inst.timer.unref?.();
      }
    }
  }
  unsubscribe(socket: Socket, key: unknown) {
    if (typeof key !== "string") return;
    void socket.leave(room(key)); this.release(socket.id, key);
  }
  unsubscribeInstrument(socket: Socket, instrumentKey: string) {
    for (const key of this.bySocket.get(socket.id) ?? []) if (this.instruments.get(key)?.instrumentKey === instrumentKey) this.unsubscribe(socket, key);
  }
  private release(socketId: string, key: string) {
    this.bySocket.get(socketId)?.delete(key);
    const inst = this.instruments.get(key); if (!inst) return;
    inst.sockets.delete(socketId);
    if (inst.sockets.size || inst.drop) return;
    inst.drop = setTimeout(() => {
      if (inst.sockets.size) return;
      inst.disposed = true; if (inst.timer) clearTimeout(inst.timer);
      this.instruments.delete(key);
    }, Number(process.env.MOEX_SECONDS_GRACE_MS) || 30000);
    inst.drop.unref?.();
  }
  dropSocket(id: string) { for (const key of [...(this.bySocket.get(id) ?? [])]) this.release(id, key); this.bySocket.delete(id); }
}
const g = globalThis as unknown as { __fomoApSeconds?: AlgopackSeconds };
export const algopackSeconds = (g.__fomoApSeconds ??= new AlgopackSeconds());
