import { ruCaFetch } from './algopack-tls';

export interface ShareRow { id: string; close: number; volume: number }
export interface BreadthDay { t: number; advancing: number; declining: number; stocks: number }
/** Compare each stock to its previous traded close, not to today's open; unchanged stocks add neither side. */
export function breadthFromHistory(history: { date: string; rows: ShareRow[] }[]): BreadthDay[] {
  const previous = new Map<string, number>(), out: BreadthDay[] = [];
  for (const day of [...history].sort((a, b) => a.date.localeCompare(b.date))) {
    let advancing = 0, declining = 0, stocks = 0;
    for (const row of day.rows) {
      if (!Number.isFinite(row.close) || !(row.close > 0)) continue;
      const before = previous.get(row.id); previous.set(row.id, row.close);
      if (before === undefined || !Number.isFinite(row.volume) || row.volume < 0) continue;
      stocks++;
      if (row.close > before) advancing += row.volume;
      else if (row.close < before) declining += row.volume;
    }
    if (stocks > 0) out.push({ t: Date.parse(`${day.date}T00:00:00+03:00`), advancing, declining, stocks });
  }
  return out;
}
const ROOT = 'https://iss.moex.com/iss';
async function json(url: string) {
  const response = await ruCaFetch(url, { signal: AbortSignal.timeout(12_000), cache: 'no-store' });
  if (!response.ok) throw new Error('breadth upstream');
  return response.json();
}
let universe: { ids: Set<string>; until: number; pending?: Promise<Set<string>> } | undefined;
async function shareIds(): Promise<Set<string>> {
  if (universe && universe.until > Date.now()) return universe.ids;
  if (universe?.pending) return universe.pending;
  const pending = (async () => {
    const data = await json(`${ROOT}/engines/stock/markets/shares/boards/TQBR/securities.json?iss.meta=off&iss.only=securities&securities.columns=SECID,SECTYPE`);
    const block = data.securities, id = block.columns.indexOf('SECID'), type = block.columns.indexOf('SECTYPE');
    const ids = new Set<string>(block.data.filter((row: unknown[]) => ['1', '2', 'D'].includes(String(row[type]))).map((row: string[]) => row[id]));
    if (!ids.size) throw new Error('breadth universe');
    universe = { ids, until: Date.now() + 3600_000 }; return ids;
  })();
  universe = { ids: universe?.ids ?? new Set(), until: 0, pending };
  try { return await pending; } catch (e) { universe = undefined; throw e; }
}
const days = new Map<string, { until: number; pending: Promise<ShareRow[]> }>();
function readDay(date: string, ids: Set<string>) {
  const old = days.get(date); if (old && old.until > Date.now()) return old.pending;
  const pending = (async () => {
    const rows: ShareRow[] = [];
    for (let start = 0; start < 3000;) {
      const data = await json(`${ROOT}/history/engines/stock/markets/shares/boards/TQBR/securities.json?date=${date}&start=${start}&iss.meta=off&iss.only=history&history.columns=SECID,CLOSE,VOLUME`);
      const block = data.history;
      if (!block || !Array.isArray(block.data)) throw new Error('breadth history');
      const id = block.columns.indexOf('SECID'), close = block.columns.indexOf('CLOSE'), volume = block.columns.indexOf('VOLUME');
      if (Math.min(id, close, volume) < 0) throw new Error('breadth columns');
      for (const row of block.data) if (ids.has(row[id]) && row[close] !== null && row[volume] !== null) rows.push({ id: row[id], close: Number(row[close]), volume: Number(row[volume]) });
      if (!block.data.length) break;
      start += block.data.length;
    }
    return rows;
  })();
  days.set(date, { until: Date.now() + 6 * 3600_000, pending });
  while (days.size > 100) days.delete(days.keys().next().value!);
  void pending.catch(() => { if (days.get(date)?.pending === pending) days.delete(date); });
  return pending;
}
// One shared bounded job per end date; charts/users never multiply the upstream request fan-out.
let currentJob: { key: string; pending: Promise<BreadthDay[]>; until: number; settled: boolean } | undefined;
export async function moexBreadth(to: string): Promise<BreadthDay[]> {
  if (currentJob && currentJob.until > Date.now()) {
    if (currentJob.key === to) return currentJob.pending;
    if (!currentJob.settled) throw new Error('breadth busy');
  }
  const pending = (async () => {
    const ids = await shareIds(), end = Date.parse(`${to}T12:00:00Z`);
    const dates = Array.from({ length: 35 }, (_, i) => new Date(end - (35 - i) * 86400_000).toISOString().slice(0, 10));
    const history: { date: string; rows: ShareRow[] }[] = []; let cursor = 0;
    await Promise.all([0, 1].map(async () => { while (cursor < dates.length) { const date = dates[cursor++]; history.push({ date, rows: await readDay(date, ids) }); } }));
    return breadthFromHistory(history);
  })();
  currentJob = { key: to, pending, until: Date.now() + 300_000, settled: false };
  try { return await pending; } catch (e) { if (currentJob?.pending === pending) currentJob = undefined; throw e; }
  finally { if (currentJob?.pending === pending) currentJob.settled = true; }
}
