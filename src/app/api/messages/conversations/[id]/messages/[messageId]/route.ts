import { Prisma } from "@prisma/client";
import { isAllowedReaction } from "@/lib/emoji-catalog";
import { redactDeletedMessage } from "@/lib/deleted-message";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

type RouteContext = { params: Promise<{ id: string; messageId: string }> };

// PATCH: Update message (pin, delete, react, edit)
export async function PATCH(request: NextRequest, context: RouteContext) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: conversationId, messageId } = await context.params;
  const userId = session.user.id!;

  // Verify participant
  const participant = await prisma.directConversationParticipant.findUnique({
    where: { conversationId_userId: { conversationId, userId } },
  });
  if (!participant) {
    return NextResponse.json({ error: "Not a participant" }, { status: 403 });
  }

  const message = await prisma.directMessage.findUnique({
    where: { id: messageId },
  });
  if (!message || message.conversationId !== conversationId) {
    return NextResponse.json({ error: "Message not found" }, { status: 404 });
  }

  const body = await request.json();

  // Delete (soft delete, only sender can delete)
  if (body.action === "delete") {
    if (message.senderId !== userId) {
      return NextResponse.json({ error: "Only sender can delete" }, { status: 403 });
    }
    const updated = await prisma.directMessage.update({
      where: { id: messageId },
      data: { isDeleted: true, text: "Сообщение удалено", fileUrl: null, fileName: null, fileType: null, isPinned: false },
      include: { sender: { select: { id: true, displayName: true, avatarUrl: true } } },
    });
    const outgoing = redactDeletedMessage(updated);
    const io = (globalThis as unknown as { io?: any }).io;
    if (io) {
      // Personal socket rooms are authenticated; notify only this conversation's participants.
      const members = await prisma.directConversationParticipant.findMany({ where: { conversationId }, select: { userId: true } });
      for (const member of members) io.to(`user_${member.userId}`).emit("dm_updated", outgoing);
    }
    return NextResponse.json({ ok: true, message: outgoing });
  }

  if (message.isDeleted) return NextResponse.json({ error: "Message deleted" }, { status: 409 });

  // Edit the text (only the sender, not a deleted message)
  if (body.action === "edit") {
    if (message.senderId !== userId) {
      return NextResponse.json({ error: "Only sender can edit" }, { status: 403 });
    }
    if (message.isDeleted) {
      return NextResponse.json({ error: "Message deleted" }, { status: 409 });
    }
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if ((!text && !message.fileUrl) || text.length > 10000) {
      return NextResponse.json({ error: "Invalid text" }, { status: 400 });
    }
    if (text === message.text) return NextResponse.json({ ok: true, text, editedAt: null });
    const upd = await prisma.directMessage.update({
      where: { id: messageId },
      data: { text, editedAt: new Date() },
      select: { text: true, editedAt: true },
    });
    return NextResponse.json({ ok: true, text: upd.text, editedAt: upd.editedAt });
  }

  // Pin/unpin (any participant can pin)
  if (body.action === "pin") {
    await prisma.directMessage.update({
      where: { id: messageId },
      data: { isPinned: !message.isPinned },
    });
    return NextResponse.json({ ok: true, isPinned: !message.isPinned });
  }

  // React with emoji
  if (body.action === "react" && body.emoji) {
    if (!isAllowedReaction(body.emoji)) return NextResponse.json({error:"Invalid emoji"},{status:400});
    const reactions = (message.reactions as Record<string, string[]>) || {};
    const emoji = body.emoji as string;

    if (!reactions[emoji]) reactions[emoji] = [];

    const idx = reactions[emoji].indexOf(userId);
    if (idx >= 0) {
      reactions[emoji].splice(idx, 1);
      if (reactions[emoji].length === 0) delete reactions[emoji];
    } else {
      reactions[emoji].push(userId);
    }

    await prisma.directMessage.update({
      where: { id: messageId },
      data: { reactions: Object.keys(reactions).length > 0 ? (reactions as any) : Prisma.JsonNull },
    });
    return NextResponse.json({ ok: true, reactions });
  }

  return NextResponse.json({ error: "Invalid action" }, { status: 400 });
}
