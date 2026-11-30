/** A hint to re-read authenticated userdata; drawing contents never go over this event. */
export const USERDATA_CHANGED = "terminal_userdata_changed";

export function emitUserDataChanged(userId: string, kind: string, key: string): void {
  const state = globalThis as unknown as { io?: { to(room: string): { emit(event: string, payload: { kind: string; key: string }): void } } };
  try { state.io?.to(`user_${userId}`).emit(USERDATA_CHANGED, { kind, key }); }
  catch { /* A socket failure cannot turn a committed write into a failed PUT. */ }
}
