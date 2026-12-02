"use client";

import { applyMessageUpdate } from "@/lib/deleted-message";

import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { getSocket } from "@/lib/socket";
import { useT } from "@/lib/i18n/client";
import { getPastedFile, consumeSharedFile, maybeOfferClipboardImage, readClipboardImageDetailed } from "@/lib/clipboard-files";
import AttachMenu from "@/components/shared/AttachMenu";
import MessageActionSheet, { isInteractiveTarget, isTouchInteraction, type SheetAction } from "@/components/chat/MessageActionSheet";
import AppRoomThread, { type RoomThreadApi, type RoomInfo } from "@/components/app/chat/AppRoomThread";
import { roomMembers } from "@/lib/app-chat";
import { beginEdit, composerParts, editQuote, endEdit, idleEdit, planSubmit, type EditState } from "@/lib/chat-edit";

import { formatMessageTime } from "@/lib/format-message-time";
import { sendOrQueue } from "@/lib/outbox/send";
import { useOutboxItems, useOutboxSent } from "@/lib/outbox/useOutbox";
import { removeItem, retryItem, type OutboxItem } from "@/lib/outbox/outbox";
import { isOnline } from "@/lib/offline/online";
import { showToast } from "@/lib/offline/toast";
import VideoPlayer from "@/components/shared/VideoPlayer";
import ImageLightbox from "@/components/shared/ImageLightbox";
import { RoomMessageHistory } from "@/lib/room-message-history";
import { readRoomMessageCache, writeRoomMessageCache } from "@/lib/chat-room-cache";

/* ── fadeIn animation ── */
const fadeInStyle = `
@keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
.animate-fadeIn { animation: fadeIn 0.3s ease-out; }
`;

/* ── Avatar color palette (no blue, no gold) ── */
const AVATAR_COLORS = [
  "bg-green-600",
  "bg-teal-600",
  "bg-emerald-600",
  "bg-cyan-600",
  "bg-amber-600",
  "bg-rose-600",
  "bg-violet-600",
  "bg-indigo-600",
];

function hashName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = name.charCodeAt(i) + ((h << 5) - h);
  }
  return Math.abs(h);
}

function getAvatarColor(name: string) {
  return AVATAR_COLORS[hashName(name) % AVATAR_COLORS.length];
}

// msg.text is user-submitted and rendered via dangerouslySetInnerHTML (to
// highlight @mentions and inline instrument emoji) — escape it first so a
// message containing raw HTML/script can't execute for every viewer.
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

/* ── Interfaces ── */
interface ReplyTo {
  id: string;
  text: string;
  user: { displayName: string };
}

interface Message {
  id: string;
  roomId?: string;
  clientId?: string;
  text: string;
  fileUrl: string | null;
  fileName: string | null;
  fileType: string | null;
  isEdited?: boolean;
  isDeleted?: boolean;
  createdAt: string;
  reactions: Record<string, string[]> | null;
  replyToId: string | null;
  replyTo: ReplyTo | null;
  user: {
    id: string;
    displayName: string;
    avatarUrl: string | null;
  };
  /** an unsent message of the offline outbox (appended to the list while it waits); pendingId = its outbox item */
  pending?: "queued" | "failed";
  pendingId?: string;
}

/** An outbox item as a message of the list: mine, with a clock / «Не отправлено» until the server twin arrives. */
function pendingToMessage(it: OutboxItem, me: Message["user"]): Message {
  const p = (it.preview || {}) as { text?: string; fileUrl?: string; fileName?: string; fileType?: string; replyToId?: string };
  return {
    id: "pending:" + it.clientId,
    text: p.text || "",
    fileUrl: p.fileUrl || null,
    fileName: p.fileName || null,
    fileType: p.fileType || null,
    createdAt: new Date(it.createdAt).toISOString(),
    reactions: null,
    replyToId: p.replyToId || null,
    replyTo: null,
    user: me,
    pending: it.status === "failed" ? "failed" : it.status === "sent" ? undefined : "queued",
    pendingId: it.clientId,
  };
}
const isPendingId = (id: string) => id.startsWith("pending:");

interface ChatRoomProps {
  roomId: string;
  roomName: string;
  isClosed?: boolean;
  isArchived?: boolean;
  onOpenDm?: (userId: string) => void;
  /** App UI: the thread is drawn by the app's own screen (same state and handlers, different look). */
  appVariant?: boolean;
  onBack?: () => void;
  /** App UI: what the room sheet shows besides the messages (private-group data and actions, a «copied» toast) */
  appInfo?: RoomInfo;
  /** App UI: where the reader stopped before this opening (asked before the room marks itself read); null = never opened */
  appReadAt?: string | null;
}

/* ── Constants ── */
const QUICK_REACTIONS = ["👍", "❤️", "😂", "🔥", "👎", "😮"];
// Instrument shortcode emojis — rendered as inline images
const INSTRUMENT_EMOJIS = [
  // Crypto (15)
  "bitcoin", "ethereum", "solana", "xrp", "bnb", "dogecoin", "cardano", "avalanche",
  "polkadot", "chainlink", "litecoin", "polygon", "toncoin", "sui-crypto", "pepe",
  // RU stocks (15)
  "sberbank", "gazprom", "lukoil", "yandex", "rosneft", "norilsk-nickel", "novatek",
  "polyus", "magnit", "vtb", "tinkoff", "mts", "aeroflot", "alrosa", "nlmk",
  // US stocks (15)
  "apple", "tesla", "microsoft", "amazon", "google", "nvidia", "meta", "netflix",
  "amd", "intel", "jpmorgan", "berkshire", "visa", "coca-cola", "disney",
  // Commodities (11)
  "oil", "gas", "euro-gas", "cocoa", "wheat", "sugar", "corn", "soy", "coffee", "gasoline", "orange-juice",
  // Metals (5)
  "gold", "silver", "platinum", "palladium", "copper",
  // Indices (11)
  "moex-index", "rts-index", "sp500", "nasdaq100", "dow-jones", "russell2000",
  "hang-seng", "hscei", "dax40", "ftse100", "nikkei225",
  // Currencies (3)
  "usd-rub", "cny-rub", "eur-usd",
];

const EMOJI_CATEGORIES = [
  { name: "Часто", labelKey: "msg.freq", emojis: ["👍", "❤️", "😂", "🔥", "👎", "😊", "🎉", "💯", "🙏", "😭", "🤣", "😍", "🥰", "😘", "😎", "🤔"] },
  { name: "Тикеры", labelKey: "chat2.tickers", emojis: INSTRUMENT_EMOJIS.map(s => `:${s}:`), isCustom: true },
  { name: "Лица", labelKey: "msg.faces", emojis: ["😀", "😃", "😄", "😁", "😅", "🤣", "😂", "🙂", "😉", "😊", "😇", "🥰", "😍", "🤩", "😘", "😗", "😚", "😙", "😋", "😛", "😜", "🤪", "😝", "🤑", "🤗", "🤭", "🤫", "🤔", "😐", "😑", "😶", "😏", "😒", "🙄", "😬", "🤥"] },
  { name: "Жесты", labelKey: "msg.gestures", emojis: ["👋", "🤚", "🖐️", "✋", "👌", "🤌", "🤏", "✌️", "🤞", "🤟", "🤘", "🤙", "👈", "👉", "👆", "👇", "👍", "👎", "✊", "👊", "🤛", "🤜", "👏", "🙌", "🤝", "🙏"] },
  { name: "Символы", labelKey: "msg.symbols", emojis: ["❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "💔", "⭐", "🌟", "✨", "⚡", "🔥", "💥", "🎉", "🎊", "💯", "✅", "❌", "⚠️", "🚀"] },
] as const;

/** The custom (ticker) emoji slugs of the picker: `:btc:` in a text is one of them, a plain `:word:` is not. */
const CUSTOM_EMOJI_SLUGS: ReadonlySet<string> = new Set(
  EMOJI_CATEGORIES.flatMap((c) => c.emojis as readonly string[]).filter((e) => e.length > 2 && e.startsWith(":") && e.endsWith(":")).map((e) => e.slice(1, -1))
);

/** What the main composer held when editing of a sent message started; it is put back after save / cancel. */
interface ComposerDraft {
  text: string;
  replyTo: Message | null;
  pending: { url: string; name: string; fileType: string } | null;
}

/* ── SVG Icons ── */
function IconBell({ active }: { active?: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill={active ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.8} className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
    </svg>
  );
}

function IconSearch() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
    </svg>
  );
}

function IconDots() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.75a.75.75 0 110-1.5.75.75 0 010 1.5zM12 12.75a.75.75 0 110-1.5.75.75 0 010 1.5zM12 18.75a.75.75 0 110-1.5.75.75 0 010 1.5z" />
    </svg>
  );
}

function IconPeople() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-4 h-4">
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
    </svg>
  );
}

function IconPaperclip() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M18.375 12.739l-7.693 7.693a4.5 4.5 0 01-6.364-6.364l10.94-10.94A3 3 0 1119.5 7.372L8.552 18.32m.009-.01l-.01.01m5.699-9.941l-7.81 7.81a1.5 1.5 0 002.112 2.13" />
    </svg>
  );
}

function IconSmile() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M15.182 15.182a4.5 4.5 0 01-6.364 0M21 12a9 9 0 11-18 0 9 9 0 0118 0zM9.75 9.75c0 .414-.168.75-.375.75S9 10.164 9 9.75 9.168 9 9.375 9s.375.336.375.75zm-.375 0h.008v.015h-.008V9.75zm5.625 0c0 .414-.168.75-.375.75s-.375-.336-.375-.75.168-.75.375-.75.375.336.375.75zm-.375 0h.008v.015h-.008V9.75z" />
    </svg>
  );
}

function IconSend() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
      <path d="M3.478 2.405a.75.75 0 00-.926.94l2.432 7.905H13.5a.75.75 0 010 1.5H4.984l-2.432 7.905a.75.75 0 00.926.94 60.519 60.519 0 0018.445-8.986.75.75 0 000-1.218A60.517 60.517 0 003.478 2.405z" />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.4} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
    </svg>
  );
}

function IconComment() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-4 h-4">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 20.25c4.97 0 9-3.694 9-8.25s-4.03-8.25-9-8.25S3 7.444 3 12c0 2.104.859 4.023 2.273 5.48.432.447.74 1.04.586 1.641a4.483 4.483 0 01-.923 1.785A5.969 5.969 0 006 21c1.282 0 2.47-.402 3.445-1.087.81.22 1.668.337 2.555.337z" />
    </svg>
  );
}

function IconReply() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-4 h-4">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 15L3 9m0 0l6-6M3 9h12a6 6 0 010 12h-3" />
    </svg>
  );
}

function IconPencil() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-4 h-4">
      <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 13.5v4.5a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V7.5A2.25 2.25 0 016 5.25h4.5" />
    </svg>
  );
}

function IconTrash() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-4 h-4">
      <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
    </svg>
  );
}

/* ── Component ── */
export default function ChatRoom({ roomId, roomName, isClosed, isArchived, onOpenDm, appVariant, onBack, appInfo, appReadAt }: ChatRoomProps) {
  const { t, locale } = useT();
  const { data: session } = useSession();
  const router = useRouter();
  const isAdmin = (session?.user as any)?.role === "ADMIN";
  const [messages, setMessages] = useState<Message[]>(() => readRoomMessageCache<Message>(roomId));
  const [cacheReadyRoom, setCacheReadyRoom] = useState<string | null>(roomId);
  const history = useRef(new RoomMessageHistory(roomId));
  history.current.select(roomId);
  useEffect(() => {
    // Activity wakes effects on a kept screen: do not erase its in-memory
    // history (topic/private rooms deliberately have no persistent cache).
    if (cacheReadyRoom === roomId) return;
    setMessages(readRoomMessageCache<Message>(roomId));
    setCacheReadyRoom(roomId);
  }, [roomId]);
  useEffect(() => {
    if (cacheReadyRoom === roomId) writeRoomMessageCache(roomId, messages);
  }, [cacheReadyRoom, messages, roomId]);
  // The paid-channel subscription ended while the chat was open (socket "room_access_revoked") or the history came back 403 needSubscription:
  // the composer is replaced by a notice with a way to the channel page (renewal). path = that page, when the server knew it.
  const [accessEnded, setAccessEnded] = useState<{ path: string | null } | null>(null);
  // offline outbox: my unsent messages of this room, drawn after the server's list (see src/lib/outbox)
  const outboxTarget = `room:${roomId}`;
  const serverIds = useMemo(() => new Set(messages.map((m) => m.id)), [messages]);
  const queued = useOutboxItems(outboxTarget, serverIds);
  const [sendingMessages, setSendingMessages] = useState<Message[]>([]);
  const activeRoomRef = useRef(roomId);
  activeRoomRef.current = roomId;
  const myId = session?.user?.id;
  const myName = (session?.user as { displayName?: string; name?: string | null } | undefined)?.displayName || session?.user?.name || "";
  const myImage = (session?.user as { image?: string | null; avatarUrl?: string | null } | undefined)?.avatarUrl ?? (session?.user as { image?: string | null } | undefined)?.image ?? null;
  const shown = useMemo(
    () => {
      const acknowledged = new Set(messages.map(m => m.clientId).filter(Boolean));
      const queuedIds = new Set(queued.map(it => it.clientId));
      const pending = sendingMessages.filter(m => m.roomId === roomId && !acknowledged.has(m.clientId) && !queuedIds.has(m.clientId!));
      return [...messages, ...(myId ? queued.map(it => pendingToMessage(it, { id: myId, displayName: myName, avatarUrl: myImage })) : []), ...pending];
    },
    [messages, queued, sendingMessages, roomId, myId, myName, myImage]
  );
  const [input, setInput] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [hoveredMsg, setHoveredMsg] = useState<string | null>(null);
  const [showReactionPicker, setShowReactionPicker] = useState<string | null>(null);
  // Touch: tapping a message selects it and opens the action sheet (there is no hover on a phone).
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const lastPointerType = useRef<string>("mouse");
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [emojiCategory, setEmojiCategory] = useState(0);
  const [mentionSearch, setMentionSearch] = useState<string | null>(null);
  const [mentionUsers, setMentionUsers] = useState<{ id: string; displayName: string }[]>([]);
  const [showAdminMenu, setShowAdminMenu] = useState(false);
  // Server-side, not localStorage (which never told the server anything, so
  // toggling it here never actually produced a notification — see
  // toggleNotification below). Fetched once as the full set of rooms this
  // user has the bell on for, so switching rooms doesn't need its own request.
  const [notifyRoomIds, setNotifyRoomIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    fetch("/api/chat/notify")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (data?.roomIds) setNotifyRoomIds(new Set<string>(data.roomIds)); })
      .catch(() => {});
  }, []);
  // Editing an own message happens in the MAIN composer (Telegram style): `edit` remembers the composer's draft meanwhile.
  const [edit, setEdit] = useState<EditState<ComposerDraft>>(() => idleEdit<ComposerDraft>());
  const editingId = edit.editingId;
  const editSaving = useRef(false);
  useEffect(() => {
    setEdit((cur) => (cur.editingId === null ? cur : idleEdit<ComposerDraft>())); // another room: no edit of the old one carries over
  }, [roomId]);
  const [uploading, setUploading] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<{ url: string; name: string; fileType: string } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const notifEnabled = notifyRoomIds.has(roomId);

  /* ── Data fetching & socket ── */
  // ChatSidebar's own unread-count fetch runs independently (mount + 20s
  // poll) and has no way to know when a mark-as-read here actually lands —
  // without this event, the badge could sit stale until the next poll,
  // making it look like "unread" never clears even right after reading.
  function markRoomRead() {
    fetch("/api/chat/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomId }),
    })
      .then((r) => { if (r.ok) window.dispatchEvent(new CustomEvent("chat:room-read", { detail: { roomId } })); })
      .catch(() => {});
  }

  const loadMessages = useCallback(() => {
    const ticket = history.current.begin(roomId);
    if (!ticket) return;
    fetch(`/api/chat/messages?roomId=${encodeURIComponent(roomId)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (!history.current.current(ticket)) return;
        if (Array.isArray(data)) setMessages(prev => history.current.merge(ticket, prev, data) ?? prev);
        else if (data?.needSubscription) setAccessEnded({ path: typeof data.path === "string" ? data.path : null });
      })
      .catch(() => {});
  }, [roomId]);

  useEffect(() => {
    setAccessEnded(null);
    loadMessages();
    setReplyTo(null);
    if (session?.user) markRoomRead();
  }, [roomId, session?.user, loadMessages]);

  // a queued message was delivered: show the server's list now
  useOutboxSent(outboxTarget, loadMessages);

  useEffect(() => {
    if (!session?.user?.id) return;

    const socket = getSocket(session.user.id);
    const joinRoom = () => socket.emit("join_room", roomId, () => loadMessages());
    socket.on("connect", joinRoom);
    if (socket.connected) joinRoom();

    const onMessage = (msg: Message) => {
      if (msg.roomId && msg.roomId !== roomId || !history.current.live(roomId, msg.id)) return;
      setMessages((prev) => prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]);
      // Room is actively open — a message arriving live shouldn't count as
      // unread once the user navigates elsewhere and back.
      if (msg.user?.id !== session.user!.id) markRoomRead();
    };
    socket.on("new_message", onMessage);

    const onUpdated = (msg: Message) => {
      if (msg.roomId && msg.roomId !== roomId || !history.current.live(roomId, msg.id)) return;
      setMessages((prev) => applyMessageUpdate(prev, msg));
    };
    socket.on("message_updated", onUpdated);

    // The server's sweep took this socket out of the room: the paid subscription is over. Stop here, don't keep a stale thread live.
    const onRevoked = (e: { roomId?: string; path?: string | null }) => {
      if (e?.roomId === roomId) setAccessEnded({ path: e.path ?? null });
    };
    socket.on("room_access_revoked", onRevoked);

    return () => {
      socket.emit("leave_room", roomId);
      socket.off("connect", joinRoom);
      socket.off("new_message", onMessage);
      socket.off("message_updated", onUpdated);
      socket.off("room_access_revoked", onRevoked);
    };
  }, [roomId, session?.user?.id, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [shown]);

  /* ── Mention logic ── */
  const uniqueUsers = useCallback(() => {
    const map = new Map<string, string>();
    messages.forEach((m) => map.set(m.user.id, m.user.displayName));
    return Array.from(map.entries()).map(([id, displayName]) => ({ id, displayName }));
  }, [messages]);

  /* a file shared into the app ("Share → FOMO") becomes the draft attachment of the room that opens */
  useEffect(() => {
    if (!session?.user?.id || new URLSearchParams(window.location.search).get("shared") !== "1") return;
    consumeSharedFile().then((f) => f && uploadAttachment(f));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id, roomId]);

  function handleContentInput() {
    // A screenshot pasted natively on a phone (keyboard clipboard, long-press → Paste) arrives as an <img> inside
    // the field; turn it into a draft attachment instead of leaving it in the text.
    const host = inputRef.current;
    if (host) {
      host.querySelectorAll("img").forEach((img) => {
        if (img.dataset.emoji) return;
        const src = img.getAttribute("src") || "";
        img.remove();
        if (!editingId && /^(data|blob):/.test(src)) {
          fetch(src)
            .then((r) => r.blob())
            .then((blob) => {
              if (blob.type.startsWith("image/")) uploadAttachment(new File([blob], `screenshot-${Date.now()}.${blob.type === "image/jpeg" ? "jpg" : "png"}`, { type: blob.type }));
            })
            .catch(() => {});
        }
      });
    }
    const val = getInputText();
    setInput(val);

    const lastAt = val.lastIndexOf("@");
    if (lastAt >= 0 && (lastAt === 0 || val[lastAt - 1] === " ")) {
      const query = val.slice(lastAt + 1).toLowerCase();
      const users = uniqueUsers().filter(
        (u) => u.id !== session?.user?.id && u.displayName.toLowerCase().includes(query)
      );
      setMentionSearch(query);
      setMentionUsers(users);
    } else {
      setMentionSearch(null);
      setMentionUsers([]);
    }
  }

  function selectMention(userName: string) {
    const el = inputRef.current;
    if (!el) return;
    const val = getInputText();
    const lastAt = val.lastIndexOf("@");
    const newInput = val.slice(0, lastAt) + `@${userName} `;
    el.textContent = newInput;
    setInput(newInput);
    setMentionSearch(null);
    setMentionUsers([]);
    // Move cursor to end
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }

  /* ── Send message ── */
  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (editingId) {
      submitEdit();
      return;
    }
    const textToSend = getInputText().trim();
    if ((!textToSend && !pendingAttachment) || !session?.user?.id) return;

    const replyToSend = replyTo;
    const attachmentToSend = pendingAttachment;
    const clientId = crypto.randomUUID();
    setSendingMessages(prev => [...prev, {
      id: `pending:${clientId}`, clientId, roomId, text: textToSend,
      fileUrl: attachmentToSend?.url ?? null, fileName: attachmentToSend?.name ?? null,
      fileType: attachmentToSend?.fileType ?? null, createdAt: new Date().toISOString(),
      user: { id: session.user.id, displayName: myName, avatarUrl: myImage },
      replyToId: replyToSend?.id ?? null, replyTo: replyToSend ? { id: replyToSend.id, text: replyToSend.text, user: replyToSend.user } : null,
      reactions: null, pending: "queued",
    }]);
    const restoreDraft = () => {
      if (activeRoomRef.current !== roomId) return;
      setInput(value => value || textToSend);
      if (inputRef.current && !inputRef.current.textContent?.trim()) inputRef.current.textContent = textToSend;
      setReplyTo(value => value ?? replyToSend);
      setPendingAttachment(value => value ?? attachmentToSend);
      showToast(t("appui.chat.sendFailed"));
    };
    setInput("");
    if (inputRef.current) inputRef.current.innerHTML = "";
    setReplyTo(null);
    setShowEmojiPicker(false);
    setPendingAttachment(null);

    try {
      // offline outbox: sent now, or kept (IndexedDB) and sent when the network is back, once
      const r = await sendOrQueue({
        kind: "room_message",
        clientId,
        target: outboxTarget,
        url: "/api/chat/messages",
        body: {
          roomId,
          text: textToSend,
          fileUrl: attachmentToSend?.url,
          fileName: attachmentToSend?.name,
          fileType: attachmentToSend?.fileType,
          replyToId: replyToSend?.id || undefined,
        },
        preview: { text: textToSend, fileUrl: attachmentToSend?.url, fileName: attachmentToSend?.name, fileType: attachmentToSend?.fileType, replyToId: replyToSend?.id },
      });
      if (r.state === "sent") {
        const msg = r.data;
        if (msg && msg.id && !msg.duplicate) {
          if (history.current.live(roomId, msg.id)) setMessages((prev) => prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]);
        }
        else loadMessages();
      } else if (r.state === "queued") {
        if (!isOnline()) showToast(t("offline.queuedToast"));
      } else restoreDraft();
    } catch { restoreDraft(); }
    finally { setSendingMessages(prev => prev.filter(m => m.clientId !== clientId)); }
  }

  /* ── File attachment ── */
  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) uploadAttachment(file);
    else if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function uploadAttachment(file: File) {
    if (!session?.user?.id || uploading) return;
    if (!isOnline()) {
      showToast(t("offline.attachHint"));
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      alert(t("chat2.fileTooLarge"));
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("type", "messages");
      const uploadRes = await fetch("/api/upload", { method: "POST", body: formData });
      if (!uploadRes.ok) throw new Error("Upload failed");
      const { url, name, fileType } = await uploadRes.json();
      // Attach as a draft — actually sending it (with whatever caption the
      // user types) is a separate step via the send button/Enter, matching
      // every other messenger instead of firing off the instant the file
      // picker closes.
      setPendingAttachment({ url, name, fileType });
      inputRef.current?.focus();
    } catch {
      alert(t("chat2.uploadFailed"));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function renderFileAttachment(msg: Message) {
    if (!msg.fileUrl) return null;
    if (msg.fileType === "image") {
      return (
        <div className="mt-1">
          <ImageLightbox src={msg.fileUrl} alt={msg.fileName || "image"} className="max-w-full sm:max-w-[320px] max-h-[360px] rounded-lg object-contain" />
        </div>
      );
    }
    if (msg.fileType === "video") {
      return <VideoPlayer src={msg.fileUrl} className="max-w-full sm:max-w-[320px] max-h-[220px] rounded-lg mt-1" />;
    }
    return (
      <a
        href={msg.fileUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-2 mt-1 px-3 py-2 bg-gray-100 dark:bg-gray-800 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 transition max-w-fit"
      >
        <IconPaperclip />
        <span className="text-sm text-gray-700 dark:text-gray-300 truncate max-w-[200px]">{msg.fileName || t("chat2.file")}</span>
      </a>
    );
  }

  /* ── Edit / delete own message ── */
  const canCompose = !accessEnded && !isClosed && !isArchived;

  /** Put a text into the main composer (custom emoji back as images, line breaks as <br>), caret at the end. */
  function setComposerText(text: string, focus = true) {
    const el = inputRef.current;
    setInput(text);
    setMentionSearch(null);
    setMentionUsers([]);
    if (!el) return;
    el.textContent = "";
    for (const part of composerParts(text, CUSTOM_EMOJI_SLUGS)) {
      if (part.k === "br") el.appendChild(document.createElement("br"));
      else if (part.k === "text") el.appendChild(document.createTextNode(part.v));
      else {
        const img = document.createElement("img");
        img.src = `/icons/instruments/${part.v.slice(1, -1)}.svg`;
        img.alt = part.v;
        img.className = "inline-block w-6 h-6 rounded-full align-middle mx-0.5";
        img.dataset.emoji = part.v;
        img.contentEditable = "false";
        el.appendChild(img);
      }
    }
    if (!focus) return;
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    el.scrollTop = el.scrollHeight;
  }

  function startEdit(msg: Message) {
    if (isPendingId(msg.id) || msg.isDeleted || !canCompose) return;
    // the composer's own draft (text, reply, attachment) waits aside; switching from one edit to another keeps the original draft
    setEdit(beginEdit(edit, msg.id, { text: getInputText(), replyTo, pending: pendingAttachment }));
    setReplyTo(null);
    setPendingAttachment(null);
    setShowEmojiPicker(false);
    setHoveredMsg(null);
    setComposerText(msg.text);
  }

  /** Leave the edit mode (cancel or after a save): the draft that was in the composer comes back. */
  function cancelEdit() {
    const { state, restore } = endEdit(edit);
    setEdit(state);
    setShowEmojiPicker(false);
    if (!restore) return;
    setComposerText(restore.text);
    setReplyTo(restore.replyTo);
    setPendingAttachment(restore.pending);
  }

  /** Enter / the check button while editing: the same PATCH as before, the text taken from the composer. */
  async function submitEdit() {
    const id = editingId;
    if (!id || editSaving.current) return;
    const original = messages.find((m) => m.id === id)?.text ?? "";
    const plan = planSubmit(original, getInputText());
    if (plan.kind === "empty") return;
    if (plan.kind === "unchanged") {
      cancelEdit();
      return;
    }
    editSaving.current = true;
    try {
      const res = await fetch(`/api/chat/messages/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "edit", text: plan.text }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const updated = await res.json();
      if (history.current.live(roomId, updated.id)) setMessages((prev) => applyMessageUpdate(prev, updated));
      cancelEdit();
    } catch {
      // keep the edit open: a long text must not be lost on a failed request
      showToast(t("chat2.editFailed"));
    } finally {
      editSaving.current = false;
    }
  }

  /** Reply to a message; a running edit is left first (the reply bar and the edit banner never stack). */
  function startReply(m: Message) {
    if (editingId) cancelEdit();
    setReplyTo(m);
    inputRef.current?.focus();
  }

  async function deleteMessage(messageId: string) {
    if (isPendingId(messageId)) return;
    if (!confirm(t("chat2.confirmDeleteMessage"))) return;
    try {
      const res = await fetch(`/api/chat/messages/${messageId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete" }),
      });
      if (res.ok) {
        const updated = await res.json();
        if (history.current.live(roomId, updated.id)) setMessages((prev) => applyMessageUpdate(prev, updated));
      }
    } catch {}
  }

  /* ── Reactions ── */
  async function toggleReaction(messageId: string, emoji: string) {
    if (isPendingId(messageId)) return;
    try {
      const res = await fetch("/api/chat/reactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId, emoji }),
      });
      if (res.ok) {
        const { reactions } = await res.json();
        if (!history.current.live(roomId, messageId)) return;
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, reactions } : m))
        );
      }
    } catch {}
    setShowReactionPicker(null);
    setSelectedMsgId(null);
  }

  /* ── Notifications ── */
  async function toggleNotification() {
    const next = !notifEnabled;
    setNotifyRoomIds((prev) => {
      const updated = new Set(prev);
      if (next) updated.add(roomId); else updated.delete(roomId);
      return updated;
    });
    try {
      const res = await fetch("/api/chat/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomId, enabled: next }),
      });
      if (!res.ok) throw new Error();
    } catch {
      // Roll back — the server never got it.
      setNotifyRoomIds((prev) => {
        const updated = new Set(prev);
        if (next) updated.delete(roomId); else updated.add(roomId);
        return updated;
      });
    }
  }

  /* ── Admin actions ── */
  async function adminAction(action: string) {
    if (!confirm(t("chat2.confirmAdminAction", { action }))) return;
    try {
      await fetch("/api/chat/rooms", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomId, action }),
      });
      window.location.reload();
    } catch {}
  }

  /* ── Emoji insert ── */
  function insertEmoji(emoji: string) {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    const isCustom = emoji.startsWith(":") && emoji.endsWith(":");
    if (isCustom) {
      const slug = emoji.slice(1, -1);
      const img = document.createElement("img");
      img.src = `/icons/instruments/${slug}.svg`;
      img.alt = emoji;
      img.className = "inline-block w-6 h-6 rounded-full align-middle mx-0.5";
      img.dataset.emoji = emoji;
      img.contentEditable = "false";
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(img);
        range.setStartAfter(img);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      } else {
        el.appendChild(img);
      }
    } else {
      document.execCommand("insertText", false, emoji);
    }
    // Sync state
    syncInput();
  }

  /* ── Extract text from contentEditable (convert img back to shortcodes) ── */
  function getInputText(): string {
    const el = inputRef.current;
    if (!el) return "";
    let text = "";
    el.childNodes.forEach((node, i) => {
      if (node.nodeType === Node.TEXT_NODE) {
        text += node.textContent || "";
      } else if (node instanceof HTMLImageElement && node.dataset.emoji) {
        text += node.dataset.emoji;
      } else if (node instanceof HTMLBRElement) {
        text += "\n";
      } else if (node instanceof HTMLElement) {
        // Multi-line paste lands as one <div>/<p> per line rather than
        // text nodes joined by <br> — without a separator here every
        // pasted line ran together as a single word.
        if (i > 0 && (node.tagName === "DIV" || node.tagName === "P")) text += "\n";
        text += node.textContent || "";
      }
    });
    return text;
  }

  function syncInput() {
    const text = getInputText();
    setInput(text);
  }

  /* ── Reply count (messages that reply to this one) ── */
  function getReplyCount(msgId: string): number {
    return messages.filter((m) => m.replyToId === msgId).length;
  }

  /* ── Paste into the composer (shared by the site layout and the app layout) ── */
  function handlePaste(e: React.ClipboardEvent<HTMLDivElement>) {
    // Default paste drops the clipboard's rich HTML into the
    // contentEditable — from some sources (Word, Docs, other
    // chat apps) that lands as deeply nested elements/comment
    // nodes getInputText() doesn't walk the same way it does
    // typed text, so the composer looked non-empty but the send
    // button (bound to synced state) stayed disabled. Force
    // plain text instead, then sync immediately.
    e.preventDefault();
    // A screenshot / copied image (Ctrl+V) becomes a draft
    // attachment, the same as picking it with the paperclip.
    const pasted = getPastedFile(e);
    if (pasted) {
      // editing changes only the text: a pasted picture does not become a draft attachment then
      if (!editingId) uploadAttachment(pasted);
      return;
    }
    const text = e.clipboardData.getData("text/plain");
    if (!text) {
      if (editingId) return;
      const seen = Array.from(e.clipboardData.types || []).join(", ") || "—";
      readClipboardImageDetailed().then(({ file: f, why }) => {
        if (f) uploadAttachment(f);
        else alert(`Картинка не вставилась (${why}; событие вставки: ${seen}). Скрепка → «Вставить из буфера обмена» или «Галерея»`);
      });
      return;
    }
    document.execCommand("insertText", false, text);
    syncInput();
  }

  /* ── Participant count ── */
  const participantCount = uniqueUsers().length;

  /* ── App UI: the same state and handlers, the app's own screen ── */
  if (appVariant) {
    const api: RoomThreadApi = {
      roomName,
      isClosed,
      isArchived,
      accessEnded: accessEnded ? { onRenew: () => (onBack ? onBack() : accessEnded.path ? router.push(accessEnded.path) : router.back()) } : null,
      participants: t(participantCount === 1 ? "chat2.participantsOne" : participantCount < 5 ? "chat2.participantsFew" : "chat2.participantsMany", { count: participantCount }),
      notifEnabled: notifEnabled,
      onToggleBell: toggleNotification,
      isAdmin,
      isRoomArchived: !!isArchived,
      onAdminAction: (action) => adminAction(action),
      messages: shown as unknown as RoomThreadApi["messages"],
      myId: session?.user?.id,
      quickReactions: QUICK_REACTIONS,
      onReact: (id, emoji) => toggleReaction(id, emoji),
      onReply: (m) => startReply(m as unknown as Message),
      onMention: (name) => insertEmoji(`@${name} `),
      onStartEdit: (m) => startEdit(m as unknown as Message),
      onDelete: (id) => deleteMessage(id),
      editingId,
      editQuote: editingId ? editQuote(messages.find((m) => m.id === editingId)?.text ?? "") : "",
      onCancelEdit: cancelEdit,
      replyTo: replyTo as unknown as RoomThreadApi["replyTo"],
      onClearReply: () => setReplyTo(null),
      pending: pendingAttachment,
      onClearPending: () => setPendingAttachment(null),
      uploading,
      onFile: uploadAttachment,
      mentionUsers: mentionSearch !== null ? mentionUsers : [],
      onPickMention: selectMention,
      inputRef,
      onInput: handleContentInput,
      onPaste: handlePaste,
      onFocusInput: () => { if (!editingId) maybeOfferClipboardImage(uploadAttachment); },
      onSend: sendMessage,
      emoji: EMOJI_CATEGORIES.map((c) => ({ key: c.name, label: t(c.labelKey), emojis: c.emojis })),
      onInsertEmoji: insertEmoji,
      onBack: onBack || (() => router.back()),
      replyCount: getReplyCount,
      onShowReplies: (id) => {
        const m = messages.find((x) => x.id === id);
        if (m) startReply(m);
      },
      members: roomMembers(messages),
      // the old page: a name opens the personal dialog with that person
      onOpenAuthor: (userId) => { if (userId !== session?.user?.id) router.push(`/messages?startWith=${userId}`); },
      info: appInfo,
      readAt: appReadAt,
    };
    return <AppRoomThread api={api} />;
  }

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: fadeInStyle }} />

      <div className="flex flex-col h-full w-full min-w-0 max-w-full overflow-hidden bg-white dark:bg-gray-900">
        {/* ── HEADER ── */}
        <div className="bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800/30 px-4 py-3 shrink-0">
          <div className="flex items-center justify-between">
            {/* Left side: name + participants */}
            <div>
              <h3 className="font-bold text-gray-900 dark:text-gray-100 text-base leading-tight">
                {roomName}
              </h3>
              <div className="flex items-center gap-1 mt-0.5">
                <span className="text-gray-400">
                  <IconPeople />
                </span>
                <span className="text-xs text-gray-400">
                  {t(participantCount === 1 ? "chat2.participantsOne" : participantCount < 5 ? "chat2.participantsFew" : "chat2.participantsMany", { count: participantCount })}
                </span>
              </div>
            </div>

            {/* Right side: bell, search, dots menu */}
            <div className="flex items-center gap-1">
              <button
                onClick={toggleNotification}
                className={`p-2 rounded-lg transition ${
                  notifEnabled
                    ? "text-green-600 bg-green-50 dark:bg-green-900/30"
                    : "text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800"
                }`}
                title={notifEnabled ? t("chat2.notifOn") : t("chat2.notifOff")}
              >
                <IconBell active={notifEnabled} />
              </button>

              <button
                className="p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800 transition"
                title={t("common.search")}
              >
                <IconSearch />
              </button>

              {/* Three-dot menu (admin controls inside) */}
              <div className="relative">
                <button
                  onClick={() => setShowAdminMenu(!showAdminMenu)}
                  className="p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800 transition"
                  title={t("chat2.menu")}
                >
                  <IconDots />
                </button>

                {showAdminMenu && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setShowAdminMenu(false)} />
                    <div className="absolute right-0 top-full mt-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg z-50 py-1 min-w-[180px]">
                      {isAdmin && (
                        <>
                          {isArchived ? (
                            <button
                              onClick={() => { setShowAdminMenu(false); adminAction("unarchive"); }}
                              className="w-full text-left px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition"
                            >
                              {t("idea.unarchive")}
                            </button>
                          ) : (
                            <button
                              onClick={() => { setShowAdminMenu(false); adminAction("archive"); }}
                              className="w-full text-left px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition"
                            >
                              {t("chat2.toArchive")}
                            </button>
                          )}
                          <button
                            onClick={() => { setShowAdminMenu(false); adminAction(isClosed ? "open" : "close"); }}
                            className="w-full text-left px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition"
                          >
                            {isClosed ? t("chat2.openChat") : t("chat2.closeChat")}
                          </button>
                          <button
                            onClick={() => { setShowAdminMenu(false); adminAction("delete"); }}
                            className="w-full text-left px-4 py-2 text-sm text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition"
                          >
                            {t("chat2.deleteChat")}
                          </button>
                        </>
                      )}
                      {!isAdmin && (
                        <div className="px-4 py-2 text-sm text-gray-400">{t("chat2.noActions")}</div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ── MESSAGES ── */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden bg-white dark:bg-gray-900 px-3 sm:px-4 py-4 min-h-0">
          {shown.length === 0 && (
            <div className="text-center text-gray-400 dark:text-gray-500 py-12 text-sm">
              {t("chat.notFound")}
            </div>
          )}

          <div className="flex flex-col gap-5">
            {shown.map((msg) => {
              const isHovered = hoveredMsg === msg.id;
              const reactions = msg.reactions || {};
              const replyCount = getReplyCount(msg.id);
              const avatarColor = getAvatarColor(msg.user.displayName);

              return (
                <div
                  key={msg.id}
                  className={`animate-fadeIn group relative rounded-lg transition-colors -mx-2 px-2 py-1 ${
                    editingId === msg.id
                      ? "bg-amber-50 dark:bg-amber-900/20 ring-1 ring-amber-300/70 dark:ring-amber-500/40"
                      : selectedMsgId === msg.id
                      ? "bg-green-50 dark:bg-green-900/20"
                      : "hover:bg-gray-50 dark:hover:bg-gray-800/50"
                  }`}
                  // Hover is a mouse-only thing: touch/pen pointers never raise the toolbar (their emulated
                  // mouseenter is unreliable and, on iOS, not sent at all for non-clickable rows).
                  onPointerDown={(e) => { lastPointerType.current = e.pointerType; }}
                  onPointerEnter={(e) => { if (e.pointerType === "mouse" && !isTouchInteraction(e.pointerType)) setHoveredMsg(msg.id); }}
                  onPointerLeave={(e) => {
                    if (e.pointerType !== "mouse") return;
                    setHoveredMsg(null);
                    if (showReactionPicker === msg.id) setShowReactionPicker(null);
                  }}
                  // Keyboard users tabbing into a message get the same toolbar.
                  onFocus={(e) => { if (e.target instanceof HTMLElement && e.target.matches(":focus-visible")) setHoveredMsg(msg.id); }}
                  onBlur={(e) => {
                    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                    setHoveredMsg((cur) => (cur === msg.id ? null : cur));
                  }}
                  onClick={(e) => {
                    if (!isTouchInteraction(lastPointerType.current)) return;
                    if (msg.isDeleted || editingId === msg.id || isInteractiveTarget(e.target)) return;
                    if (window.getSelection()?.toString()) return; // user is selecting text, not tapping
                    setHoveredMsg(null);
                    setShowReactionPicker(null);
                    setSelectedMsgId(msg.id);
                  }}
                >
                  <div className="flex gap-3">
                    {/* Avatar */}
                    {msg.user.avatarUrl ? (
                      <img src={msg.user.avatarUrl} alt="" className="w-10 h-10 rounded-full shrink-0" />
                    ) : (
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0 ${avatarColor}`}>
                        {getInitials(msg.user.displayName)}
                      </div>
                    )}

                    {/* Content */}
                    <div className="flex-1 min-w-0">
                      {/* Name + time */}
                      <div className="flex items-baseline gap-2">
                        <button
                          onClick={() => {
                            if (msg.user.id !== session?.user?.id) {
                              router.push(`/messages?startWith=${msg.user.id}`);
                            }
                          }}
                          className={`font-bold text-sm ${msg.user.id !== session?.user?.id ? "text-gray-900 dark:text-gray-100 hover:text-green-600 dark:hover:text-green-400 cursor-pointer" : "text-gray-900 dark:text-gray-100 cursor-default"}`}
                        >
                          {msg.user.displayName}
                        </button>
                        <span className="text-xs text-gray-400 dark:text-gray-500">
                          {formatMessageTime(msg.createdAt, locale)}
                        </span>
                        {msg.pending === "queued" && (
                          <span data-pending="queued" className="text-xs text-gray-400" title={t("offline.pendingMark")}>{"\u{1F551}"}</span>
                        )}
                        {msg.pending === "failed" && msg.pendingId && (
                          <span data-pending="failed" className="text-xs text-red-600">
                            {"\u26A0\uFE0F"} {t("offline.failedMark")}{" "}
                            <button type="button" className="underline font-semibold" onClick={() => void retryItem(msg.pendingId!)}>{t("offline.retry")}</button>{" "}
                            <button type="button" className="underline font-semibold" onClick={() => void removeItem(msg.pendingId!)}>{t("offline.remove")}</button>
                          </span>
                        )}
                      </div>

                      {/* Reply preview */}
                      {msg.replyTo && !msg.isDeleted && (
                        <div className="mt-1 mb-1 pl-3 border-l-2 border-green-400 bg-green-50/50 dark:bg-green-900/20 rounded-r py-1 pr-2 max-w-full">
                          <span className="text-xs font-semibold text-green-600 dark:text-green-400">
                            {msg.replyTo.user.displayName}
                          </span>
                          <span className="text-xs text-gray-500 dark:text-gray-400 ml-1.5 break-words">
                            {msg.replyTo.text.slice(0, 80)}
                          </span>
                        </div>
                      )}

                      {/* Message text — flat style, no bubble */}
                      {msg.isDeleted ? (
                        <p className="text-sm text-gray-400 dark:text-gray-500 italic mt-0.5">{t("msg.deleted")}</p>
                      ) : (
                        <>
                          {msg.text && (
                            <p
                              className="text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap break-words [overflow-wrap:anywhere] mt-0.5 leading-relaxed"
                              dangerouslySetInnerHTML={{
                                __html: escapeHtml(msg.text)
                                  .replace(
                                    /(https?:\/\/[^\s<>"']+)/g,
                                    '<a href="$1" target="_blank" rel="noopener noreferrer nofollow" class="text-green-600 dark:text-green-400 hover:underline break-all">$1</a>'
                                  )
                                  .replace(
                                    /@(\S+)/g,
                                    '<span class="font-semibold text-green-600 dark:text-green-400">@$1</span>'
                                  )
                                  .replace(
                                    /:([a-z0-9-]+):/g,
                                    '<img src="/icons/instruments/$1.svg" alt="$1" class="inline-block w-8 h-8 rounded-full align-middle mx-0.5" />'
                                  ),
                              }}
                            />
                          )}
                          {renderFileAttachment(msg)}
                          {msg.isEdited && <span className="text-[10px] text-gray-400 dark:text-gray-500">{t("chat2.edited")}</span>}
                        </>
                      )}

                      {/* Reply count, when there are any — reply itself happens via the hover toolbar's reply icon */}
                      {!msg.isDeleted && replyCount > 0 && (
                        <div className="mt-1.5">
                          <button
                            onClick={() => startReply(msg)}
                            className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition"
                          >
                            <IconComment />
                            <span>{t(replyCount === 1 ? "chat2.repliesOne" : replyCount < 5 ? "chat2.repliesFew" : "chat2.repliesMany", { count: replyCount })}</span>
                          </button>
                        </div>
                      )}

                      {/* Emoji reactions — heart/dislike (fed into reputation) and everything else share one pill list, added via the hover toolbar's reaction picker */}
                      {!msg.isDeleted && Object.keys(reactions).length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {Object.entries(reactions)
                            .map(([emoji, userIds]) => {
                              const myReaction = userIds.includes(session?.user?.id || "");
                              return (
                                <button
                                  key={emoji}
                                  onClick={() => toggleReaction(msg.id, emoji)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 min-h-8 pointer-fine:min-h-0 rounded-full text-xs transition border ${
                                    myReaction
                                      ? "bg-green-100 dark:bg-green-900/40 border-green-300 dark:border-green-700"
                                      : "bg-gray-100 dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:bg-gray-200 dark:hover:bg-gray-700"
                                  }`}
                                >
                                  <span>{emoji}</span>
                                  <span className="text-[10px] text-gray-600 dark:text-gray-400">{userIds.length}</span>
                                </button>
                              );
                            })}
                        </div>
                      )}
                    </div>

                    {/* Hover actions toolbar */}
                    {isHovered && !msg.isDeleted && editingId !== msg.id && (
                      <div className="absolute top-0 right-2 flex items-center gap-0.5 bg-white dark:bg-gray-800 shadow-md rounded-lg px-1 py-0.5 border border-gray-200 dark:border-gray-700 z-10">
                        <button
                          onClick={() => startReply(msg)}
                          className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-gray-400 hover:text-gray-600 transition"
                          title={t("msg.reply")}
                        >
                          <IconReply />
                        </button>
                        <button
                          onClick={() => {
                            setInput((prev) => prev + `@${msg.user.displayName} `);
                            inputRef.current?.focus();
                          }}
                          className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-gray-400 hover:text-gray-600 transition text-xs font-bold"
                          title={t("chat2.mention")}
                        >
                          @
                        </button>
                        <button
                          onClick={() => setShowReactionPicker(showReactionPicker === msg.id ? null : msg.id)}
                          className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-gray-400 hover:text-gray-600 transition"
                          title={t("chat2.reaction")}
                        >
                          <IconSmile />
                        </button>
                        {msg.user.id === session?.user?.id && (
                          <>
                            {canCompose && (
                              <button
                                onClick={() => startEdit(msg)}
                                className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-gray-400 hover:text-gray-600 transition"
                                title={t("common.edit")}
                              >
                                <IconPencil />
                              </button>
                            )}
                            <button
                              onClick={() => deleteMessage(msg.id)}
                              className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded text-gray-400 hover:text-red-500 transition"
                              title={t("common.delete")}
                            >
                              <IconTrash />
                            </button>
                          </>
                        )}
                      </div>
                    )}

                    {/* Quick reaction picker */}
                    {showReactionPicker === msg.id && (
                      <div className="absolute top-8 right-2 flex items-center gap-0.5 bg-white dark:bg-gray-800 shadow-lg rounded-lg px-1.5 py-1 border border-gray-200 dark:border-gray-700 z-20">
                        {QUICK_REACTIONS.map((emoji) => (
                          <button
                            key={emoji}
                            onClick={() => toggleReaction(msg.id, emoji)}
                            className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-sm hover:scale-125 transition-transform"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div ref={bottomRef} />
        </div>

        {/* ── Touch action sheet for the tapped message ── */}
        {(() => {
          const sel = selectedMsgId ? messages.find((m) => m.id === selectedMsgId) : null;
          if (!sel || sel.isDeleted) return null;
          const actions: SheetAction[] = [
            { key: "reply", label: t("msg.reply"), icon: <IconReply />, onSelect: () => { setSelectedMsgId(null); startReply(sel); } },
            {
              key: "mention", label: t("chat2.mention"), icon: <span className="text-sm font-bold">@</span>,
              onSelect: () => { setInput((prev) => prev + `@${sel.user.displayName} `); setSelectedMsgId(null); inputRef.current?.focus(); },
            },
          ];
          if (sel.user.id === session?.user?.id) {
            if (canCompose) actions.push({ key: "edit", label: t("common.edit"), icon: <IconPencil />, onSelect: () => { setSelectedMsgId(null); startEdit(sel); } });
            actions.push(
              { key: "delete", label: t("common.delete"), icon: <IconTrash />, danger: true, onSelect: () => { setSelectedMsgId(null); deleteMessage(sel.id); } },
            );
          }
          return (
            <MessageActionSheet
              key={sel.id}
              author={sel.user.displayName}
              preview={sel.text.slice(0, 80)}
              reactions={QUICK_REACTIONS}
              mine={Object.entries(sel.reactions || {}).filter(([, ids]) => ids.includes(session?.user?.id || "")).map(([e]) => e)}
              reactionLabel={t("chat2.reaction")}
              closeLabel={t("common.cancel")}
              actions={actions}
              onReact={(emoji) => toggleReaction(sel.id, emoji)}
              onClose={() => setSelectedMsgId(null)}
            />
          );
        })()}

        {/* ── Pending attachment preview ── */}
        {pendingAttachment && (
          <div className="bg-gray-50 dark:bg-gray-800 border-t border-gray-100 dark:border-gray-800/30 px-4 py-2 flex items-center gap-2 shrink-0">
            {pendingAttachment.fileType === "image" ? (
              <img src={pendingAttachment.url} alt="" className="w-10 h-10 rounded object-cover shrink-0" />
            ) : (
              <span className="shrink-0 text-gray-400"><IconPaperclip /></span>
            )}
            <div className="flex-1 min-w-0 text-sm text-gray-600 dark:text-gray-300 truncate">{pendingAttachment.name}</div>
            <button
              onClick={() => setPendingAttachment(null)}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 shrink-0 p-1"
              title={t("chat2.removeAttachment")}
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        {/* ── Reply preview bar ── */}
        {replyTo && (
          <div className="bg-green-50 dark:bg-green-900/20 border-t border-gray-100 dark:border-gray-800/30 px-4 py-2 flex items-center gap-2 shrink-0">
            <div className="flex-1 min-w-0">
              <div className="text-xs text-green-600 dark:text-green-400 font-semibold">
                {t("chat2.replyFor")} {replyTo.user.displayName}
              </div>
              <div className="text-xs text-gray-500 dark:text-gray-400 line-clamp-2 break-words">{replyTo.text}</div>
            </div>
            <button
              onClick={() => setReplyTo(null)}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 shrink-0 p-1"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        {/* ── Editing banner: the message being edited is in the composer below ── */}
        {editingId && canCompose && (
          <div className="bg-amber-50 dark:bg-amber-900/20 border-t border-gray-100 dark:border-gray-800/30 px-4 py-2 flex items-center gap-2 shrink-0">
            <span className="text-amber-600 dark:text-amber-400 shrink-0"><IconPencil /></span>
            <div className="flex-1 min-w-0">
              <div className="text-xs text-amber-600 dark:text-amber-400 font-semibold">{t("chat2.editingMessage")}</div>
              <div className="text-xs text-gray-500 dark:text-gray-400 truncate">{editQuote(messages.find((m) => m.id === editingId)?.text ?? "")}</div>
            </div>
            <button
              type="button"
              onClick={cancelEdit}
              title={t("common.cancel")}
              aria-label={t("common.cancel")}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 shrink-0 p-1"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        {/* ── Mention suggestions ── */}
        {mentionSearch !== null && mentionUsers.length > 0 && (
          <div className="bg-white dark:bg-gray-800 border-t border-gray-100 dark:border-gray-800/30 px-4 py-1.5 shrink-0">
            <div className="flex flex-wrap gap-1">
              {mentionUsers.slice(0, 8).map((u) => (
                <button
                  key={u.id}
                  onClick={() => selectMention(u.displayName)}
                  className="px-2.5 py-1 text-xs bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-green-100 dark:hover:bg-green-900/30 transition text-gray-700 dark:text-gray-300"
                >
                  @{u.displayName}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ── INPUT AREA ── */}
        {accessEnded ? (
          <div className="bg-gray-50 dark:bg-gray-800 border-t border-gray-100 dark:border-gray-800/30 px-4 py-3 text-center text-sm text-gray-500">
            {t("chat2.accessEnded")}
            {accessEnded.path && (
              <button type="button" onClick={() => router.push(accessEnded.path!)} className="ml-2 font-medium text-green-600 hover:underline">
                {t("chat2.accessRenew")}
              </button>
            )}
          </div>
        ) : isClosed || isArchived ? (
          <div className="bg-gray-50 dark:bg-gray-800 border-t border-gray-100 dark:border-gray-800/30 px-4 py-3 text-center text-sm text-gray-500">
            {isArchived ? t("chat2.roomArchived") : t("chat2.roomClosed")}
          </div>
        ) : (
          <form
            onSubmit={sendMessage}
            className={`bg-white dark:bg-gray-900 border-t border-gray-100 dark:border-gray-800/30 px-4 py-3 flex ${editingId ? "items-end" : "items-center"} gap-2 shrink-0 relative`}
          >
            {/* Paperclip / attach (an edit changes only the text, the attachments stay as they are) */}
            {!editingId && (
              <AttachMenu
                onFile={uploadAttachment}
                uploading={uploading}
                title={t("msg.attachFile")}
                className="p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800 transition disabled:opacity-50"
              >
                <IconPaperclip />
              </AttachMenu>
            )}

            {/* Text input wrapper */}
            <div className="flex-1 relative min-w-0">
              <div
                ref={inputRef}
                contentEditable
                suppressContentEditableWarning
                onInput={handleContentInput}
                onFocus={() => { if (!editingId) maybeOfferClipboardImage(uploadAttachment); }}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && editingId) {
                    e.preventDefault();
                    cancelEdit();
                    return;
                  }
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage(e as any);
                  }
                }}
                data-placeholder={t("chat.writeMessage")}
                className={`w-full pl-3 pr-10 py-2.5 border border-gray-300 dark:border-gray-600 rounded-[20px] text-sm leading-5 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent bg-white dark:bg-gray-800 dark:text-gray-100 empty:before:content-[attr(data-placeholder)] empty:before:text-gray-400 dark:empty:before:text-gray-500 min-h-[42px] ${editingId ? "max-h-[40vh]" : "max-h-[62px]"} overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] [word-break:break-word] [&_img]:inline-block [&_img]:align-middle`}
              />

              {/* Emoji button inside input */}
              <button
                type="button"
                onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition"
              >
                <IconSmile />
              </button>
            </div>

            {/* Emoji picker popup */}
            {showEmojiPicker && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowEmojiPicker(false)} />
                <div className="absolute bottom-16 left-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl z-50 w-72">
                  <div className="flex border-b border-gray-100 dark:border-gray-800/30">
                    {EMOJI_CATEGORIES.map((cat, i) => (
                      <button
                        key={cat.name}
                        type="button"
                        onClick={() => setEmojiCategory(i)}
                        className={`flex-1 py-2 text-xs transition ${
                          emojiCategory === i
                            ? "text-green-600 border-b-2 border-green-600"
                            : "text-gray-400 hover:text-gray-600"
                        }`}
                      >
                        {t(cat.labelKey)}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-8 gap-0.5 p-2 max-h-48 overflow-y-auto">
                    {EMOJI_CATEGORIES[emojiCategory].emojis.map((emoji) => {
                      const isCustom = typeof emoji === "string" && emoji.startsWith(":") && emoji.endsWith(":");
                      const slug = isCustom ? emoji.slice(1, -1) : "";
                      return (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => insertEmoji(emoji)}
                          className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-lg transition flex items-center justify-center"
                          title={isCustom ? slug : undefined}
                        >
                          {isCustom ? (
                            <img src={`/icons/instruments/${slug}.svg`} alt={slug} className="w-8 h-8 rounded-full" />
                          ) : emoji}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {/* Send button */}
            <button
              type="submit"
              disabled={editingId ? !input.trim() : !input.trim() && !pendingAttachment}
              title={editingId ? t("common.save") : undefined}
              aria-label={editingId ? t("common.save") : undefined}
              className="w-10 h-10 flex items-center justify-center rounded-full bg-green-600 text-white hover:bg-green-700 transition-all hover:scale-105 active:scale-95 disabled:opacity-40 disabled:hover:scale-100 shrink-0"
            >
              {editingId ? <IconCheck /> : <IconSend />}
            </button>
          </form>
        )}
      </div>
    </>
  );
}
