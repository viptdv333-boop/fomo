import { Server as SocketIOServer } from "socket.io";
import { Server as HTTPServer } from "http";
import { PrismaClient } from "@prisma/client";
import { priceStreamer } from "./price-streamer";
import { moexSeconds } from "./moex-trades";
import { algopackSeconds } from "./algopack-seconds";
import { algopackPublicFlag } from "../src/lib/algopack";
import { decryptKey } from "../src/lib/data/crypto";
import { subscribeSeconds } from "./seconds-router";
import { startAlertScheduler } from "./alert-scheduler";
import { startSubscriptionExpiryNotices } from "./subscription-expiry";
import { startSubscriptionSweep } from "./subscription-sweep";
import { startSubscriptionExpireSweep } from "./subscription-expire-sweep";
import { startCalendarReminders } from "./calendar-reminders";
import { canAccessRoom, channelPathForRoom } from "../src/lib/channel-access";
import { translate } from "../src/lib/i18n/dictionaries";
import { dispatchNotification } from "../src/lib/notify-dispatch";
import { toPlainText } from "../src/lib/notify-text";
import { isTerminalSite, siteUrl } from "../src/lib/site-mode";

const prisma = new PrismaClient();
const secondsKeys = new Map<string, { at: number; ap: string; broker: boolean }>();
async function secondsAccess(userId: string) {
  const hit = secondsKeys.get(userId); if (hit && Date.now() - hit.at < 15000) return hit;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  const admin = user?.role === "ADMIN" || user?.role === "OWNER";
  const ownOnly = process.env.MOEX_OWN_KEYS_ONLY === "1";
  const connections = await prisma.dataConnection.findMany({ where: { userId, enabled: true, provider: { in: ["algopack", "tinvest"] } }, select: { provider: true, keyEnc: true } });
  const ownAp = connections.find((r) => r.provider === "algopack");
  let ap = admin || !ownOnly ? process.env.ALGOPACK_KEY || "" : "";
  if (!admin && ownAp) ap = decryptKey(ownAp.keyEnc) || ap;
  const value = { at: Date.now(), ap: admin || algopackPublicFlag() ? ap : "", broker: admin || !ownOnly || connections.some((r) => r.provider === "tinvest" && !!decryptKey(r.keyEnc)) };
  secondsKeys.set(userId, value);
  if (secondsKeys.size > 2000) secondsKeys.delete(secondsKeys.keys().next().value!);
  return value;
}

/**
 * Live MOEX data over the socket (second candles) goes to every signed-in user, as before. MOEX_OWN_KEYS_ONLY=1 limits it to people who
 * connected their own T-Invest key (Settings -> Data providers) and to the site admins, who use the server's own token.
 */
async function moexEntitled(userId: string): Promise<boolean> {
  if (process.env.MOEX_OWN_KEYS_ONLY !== "1") return true;
  try {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (u?.role === "ADMIN" || u?.role === "OWNER") return true;
    const c = await prisma.dataConnection.findFirst({ where: { userId, provider: "tinvest", enabled: true }, select: { provider: true } });
    return !!c;
  } catch {
    return false;
  }
}

// Store io instance globally so API routes can access it
const globalForIO = globalThis as unknown as { io: SocketIOServer | undefined; onlineUsers: Map<string, number> | undefined };

/** Map<userId, connectionCount> — tracks which users are currently connected */
export function getOnlineUsers(): Map<string, number> {
  if (!globalForIO.onlineUsers) globalForIO.onlineUsers = new Map();
  return globalForIO.onlineUsers;
}

export function getIOInstance(): SocketIOServer | null {
  return globalForIO.io ?? null;
}

export function initSocket(httpServer: HTTPServer) {
  const io = new SocketIOServer(httpServer, {
    path: "/api/socketio",
    addTrailingSlash: false,
    cors: {
      // terminal.fomo.spot answers its own origin only; the main site keeps its open CORS as before
      origin: isTerminalSite() ? siteUrl() : "*",
      methods: ["GET", "POST"],
    },
  });

  // Store globally
  globalForIO.io = io;
  moexSeconds.attach(io);
  algopackSeconds.attach(io);

  io.use(async (socket, next) => {
    const userId = socket.handshake.auth.userId;
    if (!userId) {
      return next(new Error("Authentication required"));
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, displayName: true, status: true },
    });

    if (!user || user.status !== "APPROVED") {
      return next(new Error("User not approved"));
    }

    socket.data.userId = user.id;
    socket.data.displayName = user.displayName;
    next();
  });

  io.on("connection", (socket) => {
    console.log(`User connected: ${socket.data.displayName}`);

    // Track online presence
    const onlineUsers = getOnlineUsers();
    const uid = socket.data.userId as string;
    onlineUsers.set(uid, (onlineUsers.get(uid) || 0) + 1);
    io.emit("user_online", uid);

    // Price streaming subscriptions
    const subscribedTickers = new Set<string>();

    socket.on("subscribe_prices", (tickers: string[]) => {
      if (!Array.isArray(tickers)) return;
      const valid = tickers.filter(t => typeof t === "string" && t.length > 0 && t.length < 20);
      for (const ticker of valid) {
        socket.join(`price_${ticker}`);
        subscribedTickers.add(ticker);
      }
      priceStreamer.subscribe(socket.id, valid);
    });

    socket.on("unsubscribe_prices", (tickers: string[]) => {
      if (!Array.isArray(tickers)) return;
      for (const ticker of tickers) {
        socket.leave(`price_${ticker}`);
        subscribedTickers.delete(ticker);
      }
      priceStreamer.unsubscribe(socket.id, tickers);
    });

    // MOEX second candles (T-Invest tape of trades, server/moex-trades.ts). Signed-in users only (the socket handshake already requires an
    // APPROVED user: real-time MOEX data is not served to guests). One ack with the last hour of 1-second bars, then "seconds_bars" updates
    // to the instrument's room. At most 10 subscribe calls per 10 seconds per socket.
    let secCalls: number[] = [];
    socket.on("seconds_subscribe", async (payload: { ticker?: unknown } | undefined, ack?: (r: unknown) => void) => {
      if (typeof ack !== "function") return;
      const now = Date.now();
      secCalls = secCalls.filter((t) => now - t < 10_000);
      if (secCalls.length >= 10) return ack({ ok: false, reason: "limit" });
      secCalls.push(now);
      try {
        const access = await secondsAccess(uid);
        ack(await subscribeSeconds(socket, payload?.ticker, access, algopackSeconds, moexSeconds));
      } catch (e) {
        console.warn("[moex-seconds] subscribe failed:", (e as Error)?.name ?? "error");
        ack({ ok: false, reason: "error" });
      }
    });

    socket.on("seconds_unsubscribe", (payload: { key?: unknown } | undefined) => {
      moexSeconds.unsubscribe(socket, payload?.key);
      algopackSeconds.unsubscribe(socket, payload?.key);
    });

    // Watchlists share the trade stream but do not download an hour of history per row.
    let quoteCalls: number[] = [];
    socket.on("moex_quotes_watch", async (payload: { tickers?: unknown } | undefined, ack?: (r: unknown) => void) => {
      if (typeof ack !== "function") return;
      const now = Date.now();
      quoteCalls = quoteCalls.filter(t => now - t < 10_000);
      if (quoteCalls.length >= 10) return ack({ ok: false, reason: "limit" });
      quoteCalls.push(now);
      try {
        if (!(await moexEntitled(uid))) return ack({ ok: false, reason: "token" });
        ack(await moexSeconds.watchQuotes(socket, payload?.tickers));
      } catch { ack({ ok: false, reason: "error" }); }
    });

    socket.on("join_room", async (roomId: string, acknowledge?: () => void) => {
      const room = await prisma.chatRoom.findUnique({ where: { id: roomId } });
      if (!room) return;
      // User-created private rooms require membership; other room types
      // (general/topic, paid-channel) keep their existing open-by-id behavior.
      if (room.ownerId) {
        const membership = await prisma.chatRoomMember.findUnique({
          where: { roomId_userId: { roomId, userId: socket.data.userId } },
        });
        if (!membership) return;
      }
      if (!(await canAccessRoom(prisma, roomId, socket.data.userId))) return;
      await socket.join(roomId);
      if (typeof acknowledge === "function") acknowledge();
    });

    socket.on("leave_room", (roomId: string) => {
      socket.leave(roomId);
    });

    // Join personal notification room
    socket.join(`user_${socket.data.userId}`);

    // Join DM conversation rooms
    socket.on("join_conversation", (conversationId: string) => {
      socket.join(`conv_${conversationId}`);
    });

    socket.on("leave_conversation", (conversationId: string) => {
      socket.leave(`conv_${conversationId}`);
    });

    socket.on("send_message", async (data: { roomId: string; text: string }) => {
      const { roomId, text } = data;
      if (!text?.trim()) return;

      const room = await prisma.chatRoom.findUnique({ where: { id: roomId } });
      if (!room) return;
      // Same gate as POST /api/chat/messages on EVERY send (not only on join_room): a closed/archived room,
      // a private room without membership, a paid channel whose subscription ended — nothing is stored or broadcast.
      if (room.isClosed || room.isArchived) return;
      if (room.ownerId) {
        const membership = await prisma.chatRoomMember.findUnique({
          where: { roomId_userId: { roomId, userId: socket.data.userId } },
        });
        if (!membership) return;
      }
      if (!(await canAccessRoom(prisma, roomId, socket.data.userId))) {
        socket.leave(roomId);
        socket.emit("room_access_revoked", { roomId, path: await channelPathForRoom(prisma, roomId).catch(() => null) });
        return;
      }

      const message = await prisma.chatMessage.create({
        data: {
          roomId,
          userId: socket.data.userId,
          text: text.trim(),
        },
        include: {
          user: {
            select: { id: true, displayName: true, avatarUrl: true },
          },
        },
      });

      io.to(roomId).emit("new_message", message);

      // Check for @mentions in message text
      const mentionRegex = /@(\S+)/g;
      const mentions = text.match(mentionRegex);
      if (mentions) {
        const mentionNames = mentions.map((m) => m.slice(1).toLowerCase());
        const mentionedUsers = await prisma.user.findMany({
          where: {
            OR: [
              { displayName: { in: mentionNames, mode: "insensitive" } },
              { fomoId: { in: mentionNames, mode: "insensitive" } },
            ],
            id: { not: socket.data.userId },
          },
          select: { id: true, locale: true },
        });

        const fullMsg = toPlainText(text);
        for (const u of mentionedUsers) {
          // Full text for e-mail / Telegram only when the mentioned user may read this room
          // (private-room member, paid-channel subscriber); otherwise the 80-char teaser as before.
          let readable = false;
          try {
            readable =
              (!room.ownerId || Boolean(await prisma.chatRoomMember.findUnique({ where: { roomId_userId: { roomId, userId: u.id } } }))) &&
              (await canAccessRoom(prisma, roomId, u.id));
          } catch {
            readable = false;
          }
          // Bell + push + the user's channels per their "mention" preferences
          // (the dispatcher also pings the socket room).
          await dispatchNotification({
            recipients: [u.id],
            type: "chat_mention",
            // In the mentioned user's own language (User.locale).
            title: translate(u.locale, "notif.chatMention.title", { name: socket.data.displayName }),
            body: text.length > 80 ? text.slice(0, 80) + "…" : text,
            link: "/chat",
            full: readable && fullMsg ? { fullText: fullMsg } : undefined,
          });
        }
      }
    });

    socket.on("disconnect", () => {
      console.log(`User disconnected: ${socket.data.displayName}`);
      moexSeconds.dropSocket(socket.id);
      algopackSeconds.dropSocket(socket.id);
      // Cleanup price subscriptions
      if (subscribedTickers.size > 0) {
        priceStreamer.unsubscribe(socket.id, [...subscribedTickers]);
      }
      const online = getOnlineUsers();
      const count = (online.get(uid) || 1) - 1;
      if (count <= 0) {
        online.delete(uid);
        io.emit("user_offline", uid);
      } else {
        online.set(uid, count);
      }
    });
  });

  // Real-time price streaming (Tinkoff poll every 2 s). No page subscribes to it right now
  // (the terminal is switched off), so it stays off unless PRICE_STREAM=1 is set.
  if (process.env.PRICE_STREAM === "1") priceStreamer.start(io);

  // Terminal price / line alerts (evaluates active PriceAlert rows every ~15 s; idle without any).
  if (process.env.ALERT_SCHEDULER !== "0") startAlertScheduler();

  // "Subscription ending soon" reminders (opt-in: SUBSCRIPTION_EXPIRY_NOTICE=1).
  startSubscriptionExpiryNotices();

  // Paid-channel rooms: a socket that joined before its subscription ended is removed from the room
  // (and told: "room_access_revoked") within a couple of minutes. SUBSCRIPTION_SWEEP=0 switches it off.
  startSubscriptionSweep(io, prisma);

  // Finished subscriptions: "active" + past endDate -> "expired" (+ one notice), expired for > EXPIRED_KEEP_DAYS (14) -> deleted,
  // so the channel owner's member list drops people whose term is over. SUBSCRIPTION_EXPIRE_SWEEP=0 switches it off.
  startSubscriptionExpireSweep();

  // Calendar reminders («колокольчик» on an event): sends "calendar_reminder" notifications when their time comes
  // (CalendarReminder rows; idle without any). CALENDAR_REMINDERS=0 switches it off.
  if (process.env.CALENDAR_REMINDERS !== "0") startCalendarReminders();

  return io;
}
