/** Exact request/message identity, never matching an outgoing message by its text. */
interface DmRow {
  id: string;
  createdAt: string;
  clientId?: string;
  pending?: "queued" | "failed";
}

export function mergeDmMessages<T extends DmRow>(server: readonly T[], local: readonly T[], queued: readonly T[]): T[] {
  const ids = new Set(server.map(m => m.id));
  const clients = new Set(server.map(m => m.clientId).filter(Boolean));
  const queuedClients = new Set(queued.map(m => m.clientId).filter(Boolean));
  const rows = [...server];
  for (const m of [...queued, ...local.filter(m => !m.clientId || !queuedClients.has(m.clientId))]) {
    if (ids.has(m.id) || (m.clientId && clients.has(m.clientId))) continue;
    ids.add(m.id);
    if (m.clientId) clients.add(m.clientId);
    rows.push(m);
  }
  // Pending messages stay at the end even when the sender's device clock is off.
  return rows.sort((a, b) => Number(!!a.pending) - Number(!!b.pending) || Date.parse(a.createdAt) - Date.parse(b.createdAt));
}
