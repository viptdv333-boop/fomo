import { redactDeletedMessage } from "@/lib/deleted-message";
import { after, NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";
import { imageUrlsFromAttachments, toPlainText } from "@/lib/notify-text";
import { claimClientRequest, parseClientId } from "@/lib/client-request";

const globalForIO = globalThis as unknown as { io: any };

type RouteContext = { params: Promise<{ id: string }> };

// GET: List messages in a conversation
export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: conversationId } = await context.params;
  const userId = session.user.id!;

  // Verify user is participant
  const participant = await prisma.directConversationParticipant.findUnique({
    where: {
      conversationId_userId: { conversationId, userId },
    },
  });

  if (!participant) {
    return NextResponse.json({ error: "Not a participant" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const cursor = searchParams.get("cursor");
  const limit = 50;

  const messages = await prisma.directMessage.findMany({
    where: { conversationId },
    orderBy: { createdAt: "desc" },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: {
      id: true,
      text: true,
      fileUrl: true,
      fileName: true,
      fileType: true,
      createdAt: true,
      senderId: true,
      replyToId: true,
      isPinned: true,
      isDeleted: true,
      editedAt: true,
      reactions: true,
      sender: {
        select: { id: true, displayName: true, avatarUrl: true },
      },
      replyTo: {
        select: {
          id: true,
          text: true,
          isDeleted: true,
          sender: { select: { displayName: true } },
        },
      },
    },
  });

  const hasMore = messages.length > limit;
  if (hasMore) messages.pop();

  const ownIds = messages.filter(m => m.senderId === userId).map(m => m.id);
  const requests = ownIds.length ? await prisma.clientRequest.findMany({
    where: { userId, kind: "dm_message", resourceId: { in: ownIds } },
    select: { resourceId: true, clientId: true },
  }) : [];
  const clientIds = new Map(requests.map(r => [r.resourceId, r.clientId]));

  // Update lastReadAt. ?peek=1 (the background warm-up of the offline mode) only looks ahead: it must not mark the conversation as read.
  if (searchParams.get("peek") !== "1") {
    await prisma.directConversationParticipant.update({
      where: {
        conversationId_userId: { conversationId, userId },
      },
      data: { lastReadAt: new Date() },
    });
  }

  return NextResponse.json({
    messages: messages.reverse().map(m => ({ ...redactDeletedMessage(m), ...(clientIds.has(m.id) ? { clientId: clientIds.get(m.id) } : {}) })),
    hasMore,
    nextCursor: hasMore ? messages[0]?.id : null,
    // where the reader stopped BEFORE this request marked the conversation read (the app's «Новые сообщения» divider)
    lastReadAt: participant.lastReadAt,
  });
}

// POST: Send a message
export async function POST(
  request: NextRequest,
  context: RouteContext
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: conversationId } = await context.params;
  const userId = session.user.id!;

  // Verify user is participant
  const participant = await prisma.directConversationParticipant.findUnique({
    where: {
      conversationId_userId: { conversationId, userId },
    },
  });

  if (!participant) {
    return NextResponse.json({ error: "Not a participant" }, { status: 403 });
  }

  const { text, replyToId, fileUrl, fileName, fileType, clientId: rawClientId } = await request.json();
  const clientId = parseClientId(rawClientId);
  if ((!text || typeof text !== "string" || text.trim().length === 0) && !fileUrl) {
    return NextResponse.json({ error: "Text or file required" }, { status: 400 });
  }

  // Offline outbox: the same clientId again (a lost reply, a retry) is answered with the first result, nothing is created or notified twice.
  const claim = await claimClientRequest(userId, clientId, "dm_message");
  if (claim.kind === "duplicate") return NextResponse.json({ duplicate: true, id: claim.resourceId });
  if (claim.kind === "busy") return NextResponse.json({ error: "Request in progress" }, { status: 409 });

  let message;
  try {
  message = await prisma.directMessage.create({
    data: {
      conversationId,
      senderId: userId,
      text: text?.trim() || "",
      ...(replyToId ? { replyToId } : {}),
      ...(fileUrl ? { fileUrl, fileName, fileType } : {}),
    },
    select: {
      id: true,
      text: true,
      fileUrl: true,
      fileName: true,
      fileType: true,
      createdAt: true,
      senderId: true,
      replyToId: true,
      isPinned: true,
      isDeleted: true,
      editedAt: true,
      reactions: true,
      sender: {
        select: { id: true, displayName: true, avatarUrl: true },
      },
      replyTo: {
        select: {
          id: true,
          text: true,
          isDeleted: true,
          sender: { select: { displayName: true } },
        },
      },
    },
  });
  } catch (e) {
    await claim.release();
    throw e;
  }
  await claim.attach(message.id);

  // Update conversation updatedAt
  await prisma.directConversation.update({
    where: { id: conversationId },
    data: { updatedAt: new Date() },
  });

  // Update sender's lastReadAt
  await prisma.directConversationParticipant.update({
    where: {
      conversationId_userId: { conversationId, userId },
    },
    data: { lastReadAt: new Date() },
  });
  // A new message makes this dialog visible again for both participants.
  await prisma.directConversationParticipant.updateMany({
    where: { conversationId },
    data: { hiddenAt: null },
  });

  // Emit via Socket.IO to conversation room
  const outgoing = { ...redactDeletedMessage(message), conversationId, ...(clientId ? { clientId } : {}) };
  const io = globalForIO.io;
  if (io) {
    io.to(`conv_${conversationId}`).emit("new_dm", outgoing);
  }

  // Notify other participants about new message
  const otherParticipants = await prisma.directConversationParticipant.findMany({
    where: { conversationId, userId: { not: userId } },
    select: { userId: true },
  });

  const senderName = message.sender.displayName;
  const preview = message.text
    ? message.text.length > 80
      ? message.text.slice(0, 80) + "…"
      : message.text
    : { key: "notif.dm.file" };

  // Full message for e-mail / Telegram of the OTHER participants of this conversation only
  // (otherParticipants above) — the bell and push keep the 80-char preview.
  const dmText = toPlainText(message.text ?? "");
  const full = dmText
    ? { fullText: dmText, author: senderName, images: imageUrlsFromAttachments(message.fileUrl ? [{ url: message.fileUrl, name: message.fileUrl }] : []) }
    : undefined;

  // The message is saved and emitted already; delivery channels must not hold its acknowledgement.
  after(async () => {
    for (const p of otherParticipants) {
      await createNotification({
        userId: p.userId,
        type: "new_message",
        title: { key: "notif.dm.title", vars: { name: senderName } },
        body: preview,
        link: "/messages",
        full,
      });
    }
  });

  return NextResponse.json(outgoing, { status: 201 });
}
