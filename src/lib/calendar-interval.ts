/** Shared calendar grid for API aggregation, timeframe controls and live candles. */
export const CALENDAR_DAY_MS = 86_400_000;
export interface CalendarInterval { count: number; unit: "D" | "W" | "M" | "Y" }
export function calendarInterval(id: string): CalendarInterval | null {
  const m = /^(\d+)?([DWMY])$/.exec(id);
  if (m) {
    const count = Number(m[1] ?? 1);
    return count >= 1 && count <= 1000 ? { count, unit: m[2] as CalendarInterval["unit"] } : null;
  }
  // Preserve previously saved custom 2d/3d ids (minutes).
  const minutes = /^\d+$/.test(id) ? Number(id) : 0;
  return minutes >= 1440 && minutes % 1440 === 0 && minutes <= 1440 * 1000 ? { count: minutes / 1440, unit: "D" } : null;
}
export function calendarIntervalMs(id: string): number {
  const c = calendarInterval(id);
  return c ? c.count * ({ D: 1, W: 7, M: 30, Y: 365 }[c.unit]) * CALENDAR_DAY_MS : 0;
}
/** Monday-anchored weeks, calendar months/years, epoch-anchored whole days. */
export function calendarBucket(timestamp: number, id: string, wallOffsetMs = 0): number {
  const c = calendarInterval(id);
  if (!c) throw new Error("Invalid calendar interval: " + id);
  const wall = timestamp + wallOffsetMs;
  const d = new Date(wall);
  let start: number;
  if (c.unit === "M") {
    const month = Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / c.count) * c.count;
    start = Date.UTC(Math.floor(month / 12), month % 12, 1);
  } else if (c.unit === "Y") start = Date.UTC(Math.floor(d.getUTCFullYear() / c.count) * c.count, 0, 1);
  else {
    const span = c.count * (c.unit === "W" ? 7 : 1) * CALENDAR_DAY_MS;
    const anchor = c.unit === "W" ? 4 * CALENDAR_DAY_MS : 0; // 1970-01-05, Monday
    start = Math.floor((wall - anchor) / span) * span + anchor;
  }
  return start - wallOffsetMs;
}
export function calendarBucketEnd(timestamp: number, id: string, wallOffsetMs = 0): number {
  const c = calendarInterval(id)!;
  const start = calendarBucket(timestamp, id, wallOffsetMs);
  const d = new Date(start + wallOffsetMs);
  if (c.unit === "M") return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + c.count, 1) - wallOffsetMs;
  if (c.unit === "Y") return Date.UTC(d.getUTCFullYear() + c.count, 0, 1) - wallOffsetMs;
  return start + calendarIntervalMs(id);
}
