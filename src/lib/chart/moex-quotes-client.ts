"use client";

import { getSocket } from "../socket";
import { MOEX_STREAM_TICKER, type MoexQuoteTick, type MoexQuoteWatch, type SecRefusal } from "../moex-seconds";
import { publishLiveQuote } from "./live-quotes";

/** A single reference-counted watch per socket, shared by all visible lists. */
const pools = new Map<string, ReturnType<typeof makePool>>();
function makePool(userId: string) {
  const socket = getSocket(userId);
  const readers = new Map<object, string[]>();
  let aliases = new Map<string, string[]>();
  let sequence = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const onQuote = (q: MoexQuoteTick) => {
    if (!q || !Number.isFinite(q.time) || !(q.price > 0)) return;
    for (const ticker of aliases.get(q.key) ?? []) publishLiveQuote({ source: "moex", ticker, price: q.price, time: q.time });
  };
  const sync = () => {
    clearTimeout(retry);
    if (!socket.connected) return;
    const mine = ++sequence;
    const tickers = document.hidden ? [] : [...new Set([...readers.values()].flat())].slice(0, 80);
    socket.timeout(30_000).emit("moex_quotes_watch", { tickers }, (err: unknown, res?: MoexQuoteWatch | SecRefusal) => {
      if (mine !== sequence || !readers.size) return;
      if (err || !res?.ok) {
        retry = setTimeout(sync, 15_000);
        return;
      }
      const next = new Map<string, string[]>();
      for (const item of res.items) if (item.key) next.set(item.key, [...(next.get(item.key) ?? []), item.ticker]);
      aliases = next;
      for (const item of res.items) if (item.quote) onQuote(item.quote);
      if (res.items.some(item => item.reason === "quota" || item.reason === "error" || item.reason === "limit")) retry = setTimeout(sync, 20_000);
    });
  };
  socket.on("moex_quote", onQuote);
  socket.on("connect", sync);
  document.addEventListener("visibilitychange", sync);
  return {
    add(tickers: string[]) {
      const id = {};
      readers.set(id, tickers);
      sync();
      return () => {
        readers.delete(id);
        sync();
        if (readers.size) return;
        sequence++;
        clearTimeout(retry);
        socket.off("moex_quote", onQuote);
        socket.off("connect", sync);
        document.removeEventListener("visibilitychange", sync);
        pools.delete(userId);
      };
    },
  };
}

export function watchMoexQuotes(tickers: string[], userId: string): () => void {
  const valid = tickers.filter(t => MOEX_STREAM_TICKER.test(t));
  if (!valid.length) return () => {};
  let pool = pools.get(userId);
  if (!pool) { pool = makePool(userId); pools.set(userId, pool); }
  return pool.add(valid);
}
