/** Keep a deleted message's identity, author and position while removing its content. */
export const DELETED_MESSAGE_TEXT = "Сообщение удалено";
export function redactDeletedMessage<T>(message: T): T {
  if (!message || typeof message !== "object") return message;
  const row = message as Record<string, unknown>;
  if (row.isDeleted) return {
    ...row, text: DELETED_MESSAGE_TEXT, fileUrl: null, fileName: null, fileType: null,
    replyTo: null, replyToId: null, forwardedFromId: null, isPinned: false,
    reactions: null, isEdited: false, editedAt: null,
  } as T;
  const reply = row.replyTo as { isDeleted?: boolean } | null | undefined;
  return reply?.isDeleted ? { ...row, replyTo: redactDeletedMessage(reply) } as T : message;
}

type UpdatableMessage = { id: string; isDeleted?: boolean; replyToId?: string | null; replyTo?: { id?: string; text: string; isDeleted?: boolean } | null };
/** An edit/deletion also replaces any quoted copy of the deleted text in this thread. */
export function applyMessageUpdate<T extends UpdatableMessage>(rows: T[], incoming: T): T[] {
  const next = redactDeletedMessage(incoming);
  return rows.map(row => {
    if (row.id === next.id) return next;
    if (next.isDeleted && row.replyTo && (row.replyToId === next.id || row.replyTo.id === next.id))
      return { ...row, replyTo: { ...row.replyTo, isDeleted: true, text: DELETED_MESSAGE_TEXT } };
    return row;
  });
}
