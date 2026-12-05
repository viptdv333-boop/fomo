import assert from 'node:assert/strict';
import { sortedWatchItems, readWatchSort, watchSort, WATCH_SORT_KIND } from '../src/lib/chart/watchlist-sort';
import { isMirroredKind } from '../src/lib/userdata-sync';
const items = [{ id: 'loss', pct: -4 }, { id: 'gain', pct: 7 }, { id: 'zero', pct: 0 }, { id: 'same', pct: 7 }, { id: 'missing', pct: undefined }, { id: 'nan', pct: NaN }, { id: 'infinite', pct: Infinity }];
const original = items.slice();
const order = (mode: 'manual' | 'change-asc' | 'change-desc') => sortedWatchItems(items, mode, i => i.pct, i => i.id === 'zero').map(i => i.id);
assert.deepEqual(order('change-asc'), ['zero','loss','gain','same','missing','nan','infinite']);
assert.deepEqual(order('change-desc'), ['zero','gain','same','loss','missing','nan','infinite']);
assert.deepEqual(order('manual'), ['zero','loss','gain','same','missing','nan','infinite']);
assert.deepEqual(items, original, 'Sorting never overwrites manual watchlist order');
assert.deepEqual(sortedWatchItems([], 'change-asc', () => null, () => false), []);
assert.equal(watchSort('change-desc'), 'change-desc'); assert.equal(watchSort('bad'), 'manual');
for (const raw of [null, 'null', '[1]', 'bad', '{"v":2,"lists":{"main":"change-asc"}}']) assert.deepEqual(readWatchSort(raw), {});
const modes = readWatchSort('{"v":1,"lists":{"main":"change-asc","second":"change-desc","bad":"whatever"}}');
assert.deepEqual(modes, { main: 'change-asc', second: 'change-desc' });
assert.equal(Object.keys(readWatchSort(JSON.stringify({v:1, lists:Object.fromEntries(Array.from({length:300},(_,i)=>['list'+i,'change-desc']))}))).length,200);
assert(isMirroredKind(WATCH_SORT_KIND), 'Sort preferences are mirrored between both sites');
const updated = sortedWatchItems(items, 'change-desc', i => i.id === 'loss' ? 12 : i.pct, () => false);
assert.equal(updated[0].id, 'loss', 'A new quote recomputes the presentation order');
console.log('PASS watch sort: both directions, negatives/zero/stable ties, missing/nonfinite last, pins-first in every mode/manual order restored, no mutation, quote updates, bounded per-list prefs and mirror kind');

for (const mode of ['manual','change-asc','change-desc'] as const) {
  const result = sortedWatchItems(items, mode, i => i.pct, i => i.id === 'missing' || i.id === 'zero');
  assert(result.slice(0, 2).every(i => i.id === 'zero' || i.id === 'missing'), 'Pinned instruments stay above every unpinned quote, including unavailable changes: '+mode);
  assert(result.slice(2).every(i => i.id !== 'zero' && i.id !== 'missing'));
}
const withPins = sortedWatchItems(items, 'change-asc', i => i.pct, i => i.id === 'gain' || i.id === 'same');
assert.deepEqual(withPins.slice(0,2).map(i=>i.id),['gain','same'],'Equal changes keep the stored order within pinned group');
