/** True only when the entire elapsed interval is covered; adjacent ranges may join, gaps may not. */
export function coversRange(cov: readonly (readonly [number, number])[], from: number, to: number): boolean {
  if (!(to > from)) return false;
  let cursor = from;
  for (const range of cov) {
    if (range[1] <= cursor) continue;
    if (range[0] > cursor) return false;
    cursor = Math.max(cursor, range[1]);
    if (cursor >= to) return true;
  }
  return false;
}
