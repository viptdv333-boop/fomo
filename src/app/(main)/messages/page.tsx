"use client";

import { applyMessageUpdate } from "@/lib/deleted-message";

import { useEffect, useRef, useState, useCallback, Suspense } from "react";
import { useSession } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { flushSync } from "react-dom";
import { mergeDmMessages } from "@/lib/dm-messages";
import AuthGuard from "@/components/layout/AuthGuard";
import { getSocket } from "@/lib/socket";
import { useT } from "@/lib/i18n/client";
import { consumeSharedFile, getPastedFile } from "@/lib/clipboard-files";
import AttachMenu from "@/components/shared/AttachMenu";
import MessageActionSheet, { isInteractiveTarget, isTouchInteraction, type SheetAction } from "@/components/chat/MessageActionSheet";
import ComposerInput, { type ComposerHandle } from "@/components/shared/ComposerInput";
import { useAppUi } from "@/components/app/useAppUi";
import AppChat from "@/components/app/chat/AppChat";
import { sendOrQueue } from "@/lib/outbox/send";
import { useOutboxItems, useOutboxSent } from "@/lib/outbox/useOutbox";
import { removeItem, retryItem, type OutboxItem } from "@/lib/outbox/outbox";
import { isOnline } from "@/lib/offline/online";
import { showToast } from "@/lib/offline/toast";
import VideoPlayer from "@/components/shared/VideoPlayer";
import ImageLightbox from "@/components/shared/ImageLightbox";
import { useMessageScroll } from "@/components/chat/useMessageScroll";



interface OtherUser {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  dmEnabled?: boolean;
}

interface LastMessage {
  id: string;
  text: string;
  createdAt: string;
  senderId: string;
}

interface Conversation {
  id: string;
  updatedAt: string;
  otherUser: OtherUser | null;
  lastMessage: LastMessage | null;
  unread: boolean;
}

interface Message {
  id: string;
  clientId?: string;
  text: string;
  fileUrl: string | null;
  fileName: string | null;
  fileType: string | null;
  createdAt: string;
  senderId: string;
  replyToId: string | null;
  isPinned: boolean;
  editedAt?: string | null;
  isDeleted: boolean;
  reactions: Record<string, string[]> | null;
  sender: { id: string; displayName: string; avatarUrl: string | null };
  replyTo: { id: string; text: string; sender: { displayName: string } } | null;
  /** an unsent message of the offline outbox (appended to the list while it waits) */
  pending?: "queued" | "failed";
  pendingId?: string;
}

function pendingToMessage(it: OutboxItem, me: Message["sender"]): Message {
  const p = (it.preview || {}) as { text?: string; fileUrl?: string; fileName?: string; fileType?: string };
  return {
    id: "pending:" + it.clientId,
    text: p.text || "",
    fileUrl: p.fileUrl || null,
    fileName: p.fileName || null,
    fileType: p.fileType || null,
    createdAt: new Date(it.createdAt).toISOString(),
    senderId: me.id,
    replyToId: null,
    isPinned: false,
    isDeleted: false,
    reactions: null,
    sender: me,
    replyTo: null,
    pending: it.status === "failed" ? "failed" : it.status === "sent" ? undefined : "queued",
    pendingId: it.clientId,
  };
}

interface Contact {
  id: string;
  nickname: string | null;
  user: { id: string; displayName: string; avatarUrl: string | null; dmEnabled: boolean };
}

const CHAT_BACKGROUNDS = [
  { id: "default", label: "Стандартный", labelKey: "msg.themeDefault", class: "" },
  { id: "green", label: "Голубой", labelKey: "msg.themeBlue", class: "bg-gradient-to-b from-green-50 to-green-100 dark:from-green-950/30 dark:to-green-900/20" },
  { id: "purple", label: "Фиолетовый", labelKey: "msg.themePurple", class: "bg-gradient-to-b from-purple-50 to-purple-100 dark:from-purple-950/30 dark:to-purple-900/20" },
  { id: "green", label: "Зелёный", labelKey: "msg.themeGreen", class: "bg-gradient-to-b from-green-50 to-green-100 dark:from-green-950/30 dark:to-green-900/20" },
  { id: "dark", label: "Тёмный", labelKey: "msg.themeDark", class: "bg-gradient-to-b from-gray-100 to-gray-200 dark:from-gray-900 dark:to-gray-950" },
  { id: "warm", label: "Тёплый", labelKey: "msg.themeWarm", class: "bg-gradient-to-b from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/20" },
];

const EMOJI_CATEGORIES = [
  { name: "Часто", labelKey: "msg.freq", emojis: ["👍", "❤️", "😂", "🔥", "👎", "😊", "🎉", "💯", "🙏", "😭", "🤣", "😍", "🥰", "😘", "😎", "🤔"] },
  { name: "Лица", labelKey: "msg.faces", emojis: ["😀", "😃", "😄", "😁", "😅", "😆", "🤣", "😂", "🙂", "😉", "😊", "😇", "🥰", "😍", "🤩", "😘", "😗", "😚", "😙", "🥲", "😋", "😛", "😜", "🤪", "😝", "🤑", "🤗", "🤭", "🤫", "🤔", "😐", "😑", "😶", "😏", "😒", "🙄", "😬", "😮‍💨", "🤥"] },
  { name: "Жесты", labelKey: "msg.gestures", emojis: ["👋", "🤚", "🖐️", "✋", "🖖", "👌", "🤌", "🤏", "✌️", "🤞", "🤟", "🤘", "🤙", "👈", "👉", "👆", "🖕", "👇", "☝️", "👍", "👎", "✊", "👊", "🤛", "🤜", "👏", "🙌", "👐", "🤲", "🤝", "🙏"] },
  { name: "Символы", labelKey: "msg.symbols", emojis: ["❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "💔", "❣️", "💕", "💞", "💓", "💗", "💖", "💘", "💝", "⭐", "🌟", "✨", "⚡", "🔥", "💥", "🎉", "🎊", "💯", "✅", "❌", "⚠️", "🚀"] },
];

export default function MessagesPageWrapper() {
  // the Android app (and the ?appui=1 preview) shows the personal dialogs inside its chat screens
  const appUi = useAppUi();
  if (appUi) {
    return (
      <AuthGuard>
        <Suspense fallback={<div className="text-gray-500 py-12 text-center">...</div>}>
          <AppChat />
        </Suspense>
      </AuthGuard>
    );
  }
  return (
    <AuthGuard>
      <Suspense fallback={<div className="text-gray-500 py-12 text-center">...</div>}>
        <MessagesPage />
      </Suspense>
    </AuthGuard>
  );
}

function MessagesPage() {
  const { t, locale } = useT();
  const timeLocale = locale === "cn" ? "zh-CN" : locale;
  const { data: session } = useSession();
  const searchParams = useSearchParams();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(
    searchParams.get("conversation")
  );
  const [messages, setMessages] = useState<Message[]>([]);
  const [liveMessages, setLiveMessages] = useState<{ convId: string; message: Message }[]>([]);
  const [outgoing, setOutgoing] = useState<{ convId: string; message: Message }[]>([]);
  const messageVersion = useRef(0);
  const activeConvRef = useRef(activeConvId); activeConvRef.current = activeConvId;
  // offline outbox: my unsent messages of the open conversation, drawn after the server's list
  const outboxTarget = activeConvId ? `dm:${activeConvId}` : null;
  const queued = useOutboxItems(outboxTarget, new Set(messages.map((m) => m.id)));
  const [newText, setNewText] = useState("");
  const [sending, setSending] = useState(false);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [showNewChat, setShowNewChat] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<{ id: string; displayName: string; avatarUrl: string | null }[]>([]);
  // tab state kept for startConversation callback
  const [tab, setTab] = useState<"chats" | "contacts">("chats"); // eslint-disable-line @typescript-eslint/no-unused-vars
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  // editing an own message: its text is in the input, «Отправить» saves it
  const [editMsg, setEditMsg] = useState<Message | null>(null);
  // another conversation: the message being edited is not in it
  useEffect(() => {
    setEditMsg(null);
  }, [activeConvId]);
  const [contextMenu, setContextMenu] = useState<{ msg: Message; x: number; y: number } | null>(null);
  // Touch (and keyboard): the message whose action sheet is open — there is no hover on a phone.
  const [sheetMsgId, setSheetMsgId] = useState<string | null>(null);
  // Mouse hover only: which message currently shows its quick-reaction row.
  const [hoveredMsgId, setHoveredMsgId] = useState<string | null>(null);
  const lastPointerType = useRef<string>("mouse");
  const [showAddContact, setShowAddContact] = useState(false);
  const [dmUsers, setDmUsers] = useState<{ id: string; displayName: string; fomoId: string | null; avatarUrl: string | null }[]>([]);
  const [contactFilter, setContactFilter] = useState("");

  // Emoji picker
  const [showEmoji, setShowEmoji] = useState(false);
  const [emojiCategory, setEmojiCategory] = useState(0);

  // File upload
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<ComposerHandle>(null);
  const [uploading, setUploading] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<{ url: string; name: string; fileType: string } | null>(null);

  // Chat settings
  const [chatBg, setChatBg] = useState(() => {
    if (typeof window !== "undefined") return localStorage.getItem("fomo-chat-bg") || "default";
    return "default";
  });
  const [showSettings, setShowSettings] = useState(false);
  const [chatNotifications, setChatNotifications] = useState(() => {
    if (typeof window !== "undefined") return localStorage.getItem("fomo-chat-notif") !== "off";
    return true;
  });
  const [chatFontSize, setChatFontSize] = useState(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("fomo-chat-font-v2");
      return saved ? Number(saved) : 1;
    }
    return 1;
  });

  // Contact/user context menu (right-click)
  const [userContextMenu, setUserContextMenu] = useState<{ userId: string; userName: string; convId?: string; x: number; y: number } | null>(null);
  const [favorites, setFavorites] = useState<string[]>(() => {
    if (typeof window !== "undefined") {
      try { return JSON.parse(localStorage.getItem("fomo-favorites") || "[]"); } catch { return []; }
    }
    return [];
  });
  const [pinnedChats, setPinnedChats] = useState<string[]>(() => {
    if (typeof window !== "undefined") {
      try { return JSON.parse(localStorage.getItem("fomo-pinned-chats") || "[]"); } catch { return []; }
    }
    return [];
  });
  const [mutedChats, setMutedChats] = useState<string[]>(() => {
    if (typeof window !== "undefined") {
      try { return JSON.parse(localStorage.getItem("fomo-muted-chats") || "[]"); } catch { return []; }
    }
    return [];
  });

  // Online presence tracking
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);

  // No extra scroll hacks needed — layout handles overflow

  useEffect(() => {
    loadConversations().then(() => {
      // Auto-start conversation if ?startWith=userId
      const startWith = searchParams.get("startWith");
      if (startWith && session?.user?.id && startWith !== session.user.id) {
        startConversation(startWith);
      }
    });
    loadContacts();
    // Fetch initial online users
    fetch("/api/users/online").then(r => r.ok ? r.json() : []).then((ids: string[]) => setOnlineUserIds(new Set(ids))).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Socket.IO for real-time DMs
  useEffect(() => {
    if (!session?.user?.id) return;
    const socket = getSocket(session.user.id);

    const handleNewDm = (msg: Message & { conversationId?: string }) => {
      if (msg?.conversationId === activeConvRef.current && msg.id && msg.sender) {
        messageVersion.current++;
        flushSync(() => setLiveMessages(prev => prev.some(m => m.message.id === msg.id) ? prev : [...prev, { convId: msg.conversationId!, message: msg }]));
      }
      // Also refresh conversation list to update last message preview
      loadConversations();
    };

    const handleUpdatedDm = (msg: Message & { conversationId?: string }) => {
      if (msg?.conversationId === activeConvRef.current && msg.id && msg.sender) {
        messageVersion.current++;
        setMessages(prev => applyMessageUpdate(prev, msg));
        const updateRows = (rows: { convId: string; message: Message }[]) => rows.map(row => row.convId === msg.conversationId
          ? { ...row, message: applyMessageUpdate([row.message], msg)[0] } : row);
        setLiveMessages(updateRows);
        setOutgoing(updateRows);
      }
      void loadConversations();
    };
    socket.on("dm_updated", handleUpdatedDm);
    socket.on("new_dm", handleNewDm);

    const handleUserOnline = (userId: string) => {
      setOnlineUserIds(prev => { const next = new Set(prev); next.add(userId); return next; });
    };
    const handleUserOffline = (userId: string) => {
      setOnlineUserIds(prev => { const next = new Set(prev); next.delete(userId); return next; });
    };
    socket.on("user_online", handleUserOnline);
    socket.on("user_offline", handleUserOffline);

    return () => {
      socket.off("new_dm", handleNewDm);
      socket.off("dm_updated", handleUpdatedDm);
      socket.off("user_online", handleUserOnline);
      socket.off("user_offline", handleUserOffline);
    };
  }, [session?.user?.id]);

  // Join/leave conversation socket rooms
  useEffect(() => {
    if (!session?.user?.id || !activeConvId) return;
    const socket = getSocket(session.user.id);
    socket.emit("join_conversation", activeConvId);
    return () => { socket.emit("leave_conversation", activeConvId); };
  }, [activeConvId, session?.user?.id]);

  useEffect(() => {
    setPendingAttachment(null);
    if (activeConvId) {
      setMessages([]);
      loadMessages(activeConvId);
      // Fallback polling at 10s (socket handles real-time)
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(() => loadMessages(activeConvId), 10000);
    }
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [activeConvId]);


  async function loadConversations() {
    const res = await fetch("/api/messages/conversations");
    if (res.ok) setConversations(await res.json());
  }

  async function loadContacts() {
    const res = await fetch("/api/contacts");
    if (res.ok) setContacts(await res.json());
  }

  async function loadMessages(convId: string) {
    const version = messageVersion.current;
    const res = await fetch(`/api/messages/conversations/${convId}/messages`);
    if (res.ok) {
      const data = await res.json();
      if (activeConvRef.current === convId && messageVersion.current === version) setMessages(data.messages);
      // the server marks the conversation read when it is fetched: refresh the header badge
      window.dispatchEvent(new Event("fomo:unread-changed"));
    }
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    const submittedText = composerRef.current?.getText() ?? newText;
    if (editMsg && activeConvId) {
      if (sending) return;
      const m = editMsg;
      if (!submittedText.trim() && !m.fileUrl) return;
      if (submittedText.trim() !== m.text) {
        setSending(true);
        const r = await fetch(`/api/messages/conversations/${activeConvId}/messages/${m.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "edit", text: submittedText }),
        }).catch(() => null);
        setSending(false);
        if (!r || !r.ok) return;
        await loadMessages(activeConvId);
        await loadConversations();
      }
      setEditMsg(null);
      setNewText("");
      return;
    }
    if ((!submittedText.trim() && !pendingAttachment) || !activeConvId || sending || uploading) return;
    const convId = activeConvId;
    const draft = { text: submittedText, file: pendingAttachment, replyTo };
    const file = pendingAttachment ? { fileUrl: pendingAttachment.url, fileName: pendingAttachment.name, fileType: pendingAttachment.fileType || "document" } : null;
    const clientId = crypto.randomUUID();
    const local: Message = {
      id: `pending:${clientId}`, clientId, text: submittedText.trim(), createdAt: new Date().toISOString(), senderId: session?.user?.id ?? "",
      fileUrl: file?.fileUrl ?? null, fileName: file?.fileName ?? null, fileType: file?.fileType ?? null,
      replyToId: replyTo?.id ?? null, replyTo: replyTo ? { id: replyTo.id, text: replyTo.text, sender: replyTo.sender } : null,
      isPinned: false, isDeleted: false, reactions: null, sender: { id: session?.user?.id ?? "", displayName: "", avatarUrl: null }, pending: "queued",
    };
    flushSync(() => {
      composerRef.current?.clear();
      setOutgoing(prev => [...prev, { convId, message: local }]);
      setNewText(""); setPendingAttachment(null); setReplyTo(null); setShowEmoji(false);
    });
    const discardLocal = () => setOutgoing(prev => prev.filter(m => m.message.clientId !== clientId));
    const restoreDraft = () => { if (activeConvRef.current !== convId) return; setNewText(value => value || draft.text); setPendingAttachment(value => value ?? draft.file); setReplyTo(value => value ?? draft.replyTo); };
    try {
      const r = await sendOrQueue({ kind: "dm_message", clientId, target: `dm:${convId}`, url: `/api/messages/conversations/${convId}/messages`,
        body: { text: draft.text, replyToId: draft.replyTo?.id, ...(file || {}) }, preview: { text: draft.text.trim(), ...(file || {}) } });
      if (r.state === "sent") {
        setOutgoing(prev => prev.map(m => m.message.clientId !== clientId ? m : { convId, message: {
          ...(r.data?.sender ? r.data : m.message), id: r.data?.id || m.message.id, clientId, pending: r.data?.id ? undefined : "queued",
        } }));
        if (activeConvRef.current === convId) {
          messageVersion.current++;
          void loadMessages(convId);
        }
        void loadConversations();
      } else if (r.state === "queued") { discardLocal(); if (!isOnline()) showToast(t("offline.queuedToast")); }
      else { discardLocal(); restoreDraft(); showToast(t("appui.chat.sendFailed")); }
    } catch { discardLocal(); restoreDraft(); showToast(t("appui.chat.sendFailed")); }

  }

  /* a file shared into the app ("Share → FOMO") is attached to the conversation that gets opened */
  useEffect(() => {
    if (!activeConvId || new URLSearchParams(window.location.search).get("shared") !== "1") return;
    consumeSharedFile().then((f) => f && uploadAttachment(f));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConvId]);

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) uploadAttachment(file);
    else if (fileInputRef.current) fileInputRef.current.value = "";
  }

  // The file is attached as a draft; it goes out with the send button / Enter
  // (with whatever caption was typed), not the moment the picker closes.
  async function uploadAttachment(file: File) {
    if (!activeConvId || uploading) return;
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
      setPendingAttachment({ url, name: name || file.name, fileType: fileType || "document" });
    } catch {
      alert(t("chat2.fileUploadError"));
    }
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function selectBg(bgId: string) {
    setChatBg(bgId);
    localStorage.setItem("fomo-chat-bg", bgId);
  }

  function toggleNotifications() {
    const next = !chatNotifications;
    setChatNotifications(next);
    localStorage.setItem("fomo-chat-notif", next ? "on" : "off");
  }

  function changeFontSize(size: number) {
    setChatFontSize(size);
    localStorage.setItem("fomo-chat-font-v2", String(size));
  }

  function toggleFavorite(userId: string) {
    const next = favorites.includes(userId)
      ? favorites.filter((id) => id !== userId)
      : [...favorites, userId];
    setFavorites(next);
    localStorage.setItem("fomo-favorites", JSON.stringify(next));
    setUserContextMenu(null);
  }

  function togglePinChat(convId: string) {
    const isPinned = pinnedChats.includes(convId);
    const next = isPinned
      ? pinnedChats.filter((id) => id !== convId)
      : pinnedChats.length >= 5
      ? pinnedChats
      : [...pinnedChats, convId];
    setPinnedChats(next);
    localStorage.setItem("fomo-pinned-chats", JSON.stringify(next));
  }

  function toggleMuteChat(convId: string) {
    const next = mutedChats.includes(convId)
      ? mutedChats.filter((id) => id !== convId)
      : [...mutedChats, convId];
    setMutedChats(next);
    localStorage.setItem("fomo-muted-chats", JSON.stringify(next));
  }

  function handleUserContextMenu(e: React.MouseEvent, userId: string, userName: string, convId?: string) {
    e.preventDefault();
    setUserContextMenu({ userId, userName, convId, x: e.clientX, y: e.clientY });
  }

  async function startConversation(userId: string) {
    const res = await fetch("/api/messages/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    });
    if (res.ok) {
      const data = await res.json();
      setActiveConvId(data.id);
      await loadConversations();
      setTab("chats");
    }
  }

  async function addContact(userId: string) {
    await fetch("/api/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contactId: userId }),
    });
    await loadContacts();
  }

  async function removeContact(contactUserId: string) {
    await fetch(`/api/contacts?contactId=${contactUserId}`, { method: "DELETE" });
    await loadContacts();
  }

  function startEdit(m: Message) {
    setReplyTo(null);
    setPendingAttachment(null);
    setShowEmoji(false);
    setEditMsg(m);
    setNewText(m.text);
  }

  async function deleteMessage(msgId: string) {
    if (!activeConvId) return;
    const response = await fetch(`/api/messages/conversations/${activeConvId}/messages/${msgId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete" }),
    });
    if (response.ok) {
      const data = await response.json();
      if (data.message) {
        messageVersion.current++;
        setMessages(prev => applyMessageUpdate(prev, data.message));
        const updateRows = (rows: { convId: string; message: Message }[]) => rows.map(row => row.convId === activeConvId
          ? { ...row, message: applyMessageUpdate([row.message], data.message)[0] } : row);
        setLiveMessages(updateRows);
        setOutgoing(updateRows);
      }
    }
    await loadMessages(activeConvId);
  }

  async function pinMessage(msgId: string) {
    if (!activeConvId) return;
    await fetch(`/api/messages/conversations/${activeConvId}/messages/${msgId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "pin" }),
    });
    await loadMessages(activeConvId);
  }

  async function reactToMessage(msgId: string, emoji: string) {
    if (!activeConvId) return;
    await fetch(`/api/messages/conversations/${activeConvId}/messages/${msgId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "react", emoji }),
    });
    await loadMessages(activeConvId);
  }

  function handleContextMenu(e: React.MouseEvent, msg: Message) {
    e.preventDefault();
    // Long-press on a phone fires contextmenu too: give it the bottom sheet (reactions + actions,
    // always inside the screen) instead of a floating menu that can run off the edge.
    if (isTouchInteraction((e.nativeEvent as PointerEvent).pointerType)) {
      if (!msg.isDeleted) { setHoveredMsgId(null); setSheetMsgId(msg.id); }
      return;
    }
    setContextMenu({ msg, x: e.clientX, y: e.clientY });
  }

  // All users for new chat dialog
  const [allChatUsers, setAllChatUsers] = useState<{ id: string; displayName: string; avatarUrl: string | null }[]>([]);

  async function loadAllChatUsers() {
    const res = await fetch("/api/users/dm-enabled");
    if (res.ok) {
      const data = await res.json();
      setAllChatUsers(data.filter((u: any) => u.id !== session?.user?.id));
    }
  }

  async function searchUsers(query: string) {
    setSearchQuery(query);
    if (query.length < 2) { setSearchResults([]); return; }
    const res = await fetch(`/api/users?search=${encodeURIComponent(query)}`);
    if (res.ok) {
      const data = await res.json();
      setSearchResults(data.filter((u: any) => u.id !== session?.user?.id));
    }
  }

  async function startNewChat(userId: string) {
    await startConversation(userId);
    setShowNewChat(false);
    setSearchQuery("");
    setSearchResults([]);
    setAllChatUsers([]);
  }

  async function loadDmUsers() {
    const res = await fetch("/api/users/dm-enabled");
    if (res.ok) {
      const data = await res.json();
      const contactIds = contacts.map(c => c.user.id);
      setDmUsers(data.filter((u: any) => u.id !== session?.user?.id && !contactIds.includes(u.id)));
    }
  }

  async function addContactFromList(userId: string) {
    await addContact(userId);
    setDmUsers(prev => prev.filter(u => u.id !== userId));
  }

  const activeConv = conversations.find((c) => c.id === activeConvId);
  const myId = session?.user?.id;
  const shown: Message[] = mergeDmMessages(messages,
    [...liveMessages, ...outgoing].filter(m => m.convId === activeConvId).map(m => m.message),
    myId ? queued.map(it => ({ ...pendingToMessage(it, { id: myId, displayName: "", avatarUrl: null }), clientId: it.clientId })) : []);
  const lastShown = shown.at(-1);
  useMessageScroll(chatContainerRef, activeConvId, lastShown?.id ?? null, lastShown?.senderId === myId);
  useOutboxSent(outboxTarget, () => { if (activeConvId) void loadMessages(activeConvId); });
  const bgClass = CHAT_BACKGROUNDS.find(b => b.id === chatBg)?.class || "";

  const QUICK_REACTIONS = ["👍", "❤️", "😂", "🔥", "👎", "😮"];

  const filteredDmUsers = contactFilter
    ? dmUsers.filter(u =>
        u.displayName.toLowerCase().includes(contactFilter.toLowerCase()) ||
        (u.fomoId && u.fomoId.toLowerCase().includes(contactFilter.toLowerCase()))
      )
    : dmUsers;

  function renderFileAttachment(msg: Message) {
    if (!msg.fileUrl) return null;
    if (msg.fileType === "image") {
      return (
        <div className="mt-1">
          <ImageLightbox src={msg.fileUrl} alt={msg.fileName || "image"} className="max-w-[240px] max-h-[200px] rounded-lg object-cover" />
        </div>
      );
    }
    if (msg.fileType === "video") {
      return (
        <VideoPlayer src={msg.fileUrl} className="max-w-[280px] max-h-[200px] rounded-lg mt-1" />
      );
    }
    // Document
    return (
      <a
        href={msg.fileUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-2 mt-1 px-3 py-2 bg-white/20 dark:bg-black/20 rounded-lg hover:bg-white/30 dark:hover:bg-black/30 transition"
      >
        <span className="text-lg">📎</span>
        <span className="text-xs truncate max-w-[180px]">{msg.fileName || t("chat2.file")}</span>
      </a>
    );
  }

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      {/* Tabs */}
      <div className="flex gap-1 mb-3 shrink-0">
        <a href="/chat" className="px-5 py-2 rounded-lg text-sm font-medium bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 transition">
          💬 {t("nav.chat")}
        </a>
        <button className="px-5 py-2 rounded-lg text-sm font-medium bg-green-600 text-white">
          ✉️ {t("chat.personal")}
        </button>
      </div>
    <div className="flex bg-white dark:bg-gray-900 rounded-xl shadow overflow-hidden flex-1 min-h-0">
      {/* Sidebar — full width on mobile, fixed width on desktop */}
      <div className={`${activeConvId ? "hidden md:flex" : "flex"} w-full md:w-80 border-r border-gray-100 dark:border-gray-800/30 flex-col`}>
        {/* Sidebar Title */}
        <div className="px-4 pt-4 pb-2">
          <h2 className="text-xl font-bold dark:text-gray-100">{t("msg.title")}</h2>
        </div>
        {/* Search */}
        <div className="px-4 pb-3">
          <div className="relative">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            <input
              type="text"
              placeholder={t("common.search")}
              className="w-full pl-9 pr-3 py-2 border dark:border-gray-700 rounded-lg text-sm focus:ring-2 focus:ring-green-500 focus:outline-none dark:bg-gray-800 dark:text-gray-100 dark:placeholder-gray-500"
            />
          </div>
        </div>
        {/* New Chat Button */}
        <div className="px-3 py-2 border-b border-gray-100 dark:border-gray-800/30">
          <button
            onClick={() => { setShowNewChat(true); loadAllChatUsers(); }}
            className="w-full py-2 bg-green-600 text-white text-sm font-medium rounded-lg hover:bg-green-700 transition"
          >
            {t("msg.newChat")}
          </button>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto">
          {conversations.length === 0 ? (
            <div className="p-4 text-gray-400 dark:text-gray-500 text-sm text-center">
              {t("msg.noDialogs")}
            </div>
          ) : (
            [...conversations]
              .sort((a, b) => {
                const aPin = pinnedChats.includes(a.id);
                const bPin = pinnedChats.includes(b.id);
                if (aPin && !bPin) return -1;
                if (!aPin && bPin) return 1;
                const aFav = favorites.includes(a.otherUser?.id || "");
                const bFav = favorites.includes(b.otherUser?.id || "");
                if (aFav && !bFav) return -1;
                if (!aFav && bFav) return 1;
                return 0;
              })
              .map((conv) => {
                const avatarColors = ['bg-green-600','bg-teal-600','bg-emerald-600','bg-cyan-600','bg-amber-600','bg-rose-600','bg-violet-600','bg-indigo-600'];
                const colorHash = (conv.otherUser?.displayName || "?").split("").reduce((acc, c) => acc + c.charCodeAt(0), 0);
                const avatarBg = avatarColors[colorHash % avatarColors.length];
                return (
                <button
                  key={conv.id}
                  onClick={() => setActiveConvId(conv.id)}
                  onContextMenu={(e) => conv.otherUser && handleUserContextMenu(e, conv.otherUser.id, conv.otherUser.displayName, conv.id)}
                  className={`w-full text-left px-4 py-3 transition-all duration-200 hover:bg-gray-50 dark:hover:bg-gray-800 ${
                    activeConvId === conv.id ? "bg-green-50 dark:bg-green-900/20 border-l-2 border-green-500" : "border-l-2 border-transparent"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="relative shrink-0">
                      <div className={`w-12 h-12 rounded-full ${conv.otherUser?.avatarUrl ? '' : avatarBg} flex items-center justify-center text-white font-bold text-base overflow-hidden`}>
                        {conv.otherUser?.avatarUrl ? (
                          <img src={conv.otherUser.avatarUrl} alt="" className="w-full h-full object-cover" />
                        ) : (
                          conv.otherUser?.displayName?.[0] || "?"
                        )}
                      </div>
                      {conv.otherUser && (
                        <span className={`absolute bottom-0 right-0 w-3 h-3 border-2 border-white dark:border-gray-900 rounded-full ${
                          conv.otherUser.dmEnabled === false
                            ? "bg-red-400"
                            : onlineUserIds.has(conv.otherUser.id)
                            ? "bg-green-500"
                            : "bg-gray-400"
                        }`} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex justify-between items-center">
                        <span className={`text-sm font-bold truncate ${conv.unread ? "text-black dark:text-white" : "text-gray-700 dark:text-gray-300"}`}>
                          {pinnedChats.includes(conv.id) && <span className="text-gray-400 mr-1 text-[10px]">📌</span>}
                          {mutedChats.includes(conv.id) && <span className="text-gray-400 mr-1 text-[10px]">🔕</span>}
                          {favorites.includes(conv.otherUser?.id || "") && <span className="text-amber-400 mr-1">★</span>}
                          {conv.otherUser?.displayName || t("msg.deletedUser")}
                        </span>
                        {conv.lastMessage && (
                          <span className="text-[11px] text-gray-400 dark:text-gray-500 ml-2 shrink-0">
                            {new Date(conv.lastMessage.createdAt).toLocaleTimeString(timeLocale, { hour: "2-digit", minute: "2-digit" })}
                          </span>
                        )}
                      </div>
                      {conv.lastMessage && (
                        <p className={`text-xs truncate mt-0.5 ${conv.unread ? "text-gray-800 dark:text-gray-100 font-medium" : "text-gray-500 dark:text-gray-400"}`}>
                          {conv.lastMessage.senderId === myId ? t("chat2.youPrefix") : ""}
                          {conv.lastMessage.text || `📎 ${t("chat2.file")}`}
                        </p>
                      )}
                    </div>
                    {conv.unread && (
                      <div className="min-w-[20px] h-5 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center px-1.5 shrink-0">
                        1
                      </div>
                    )}
                  </div>
                </button>
                );
              })
          )}
        </div>
      </div>

      {/* Chat area — full width on mobile when chat selected */}
      <div className={`${activeConvId ? "flex" : "hidden md:flex"} flex-1 flex-col`}>
        {activeConvId && activeConv ? (
          <>
            {/* Header */}
            <div className="px-3 sm:px-6 py-3 border-b border-gray-100 dark:border-gray-800/30 flex items-center gap-3">
              {/* Mobile back button */}
              <button
                onClick={() => setActiveConvId(null)}
                className="md:hidden p-1 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
              </button>
              {(() => {
                const headerColors = ['bg-green-600','bg-teal-600','bg-emerald-600','bg-cyan-600','bg-amber-600','bg-rose-600','bg-violet-600','bg-indigo-600'];
                const headerHash = (activeConv.otherUser?.displayName || "?").split("").reduce((acc, c) => acc + c.charCodeAt(0), 0);
                const headerBg = headerColors[headerHash % headerColors.length];
                return (
                  <div className={`w-10 h-10 rounded-full ${activeConv.otherUser?.avatarUrl ? '' : headerBg} flex items-center justify-center text-white font-bold text-sm overflow-hidden`}>
                    {activeConv.otherUser?.avatarUrl ? (
                      <img src={activeConv.otherUser.avatarUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      activeConv.otherUser?.displayName?.[0] || "?"
                    )}
                  </div>
                );
              })()}
              <div className="flex flex-col">
                <Link href={`/profile/${activeConv.otherUser?.id}`} className="font-bold text-sm hover:text-green-600 dark:text-gray-100 dark:hover:text-green-400 leading-tight">
                  {activeConv.otherUser?.displayName || t("msg.deletedUser")}
                </Link>
                <span className={`text-xs ${
                  activeConv.otherUser?.dmEnabled === false
                    ? "text-red-400"
                    : activeConv.otherUser && onlineUserIds.has(activeConv.otherUser.id)
                    ? "text-green-500"
                    : "text-gray-400"
                }`}>
                  {activeConv.otherUser?.dmEnabled === false
                    ? t("msg.doNotDisturb")
                    : activeConv.otherUser && onlineUserIds.has(activeConv.otherUser.id)
                    ? t("msg.online")
                    : t("msg.offline")}
                </span>
              </div>

              {/* Add to contacts */}
              {activeConv.otherUser && !contacts.find((c) => c.user.id === activeConv.otherUser!.id) && (
                <button
                  onClick={() => addContact(activeConv.otherUser!.id)}
                  className="text-xs text-green-600 hover:text-green-800 dark:text-green-400 dark:hover:text-green-300"
                >
                  + {t("msg.addContact")}
                </button>
              )}

              {/* Header action icons */}
              <div className="ml-auto flex items-center gap-1">
                <button className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition" title={t("msg.call")}>
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
                </button>
                <button className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition" title={t("msg.videoCall")}>
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/></svg>
                </button>
                <button
                  onClick={() => activeConv.otherUser && toggleFavorite(activeConv.otherUser.id)}
                  className={`p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition ${favorites.includes(activeConv.otherUser?.id || "") ? "text-amber-400" : "text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"}`}
                  title={t("msg.favorites")}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill={favorites.includes(activeConv.otherUser?.id || "") ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                </button>
              </div>

              {/* Settings gear */}
              <div className="relative">
                <button
                  onClick={() => setShowSettings(!showSettings)}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition"
                  title={t("msg.chatSettings")}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>
                </button>
                {showSettings && (
                  <div className="absolute right-0 top-full mt-1 bg-white dark:bg-gray-800 shadow-lg border dark:border-gray-700 rounded-xl p-4 z-50 w-64" onClick={(e) => e.stopPropagation()}>
                    <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-3 uppercase tracking-wide">{t("msg.chatSettings")}</div>

                    {/* Background */}
                    <div className="mb-4">
                      <div className="text-xs text-gray-600 dark:text-gray-300 mb-2">{t("chat2.chatBackground")}</div>
                      <div className="grid grid-cols-3 gap-2">
                        {CHAT_BACKGROUNDS.map(bg => (
                          <button
                            key={bg.id}
                            onClick={() => selectBg(bg.id)}
                            className={`h-10 rounded-lg border-2 transition ${
                              bg.class || "bg-white dark:bg-gray-900"
                            } ${chatBg === bg.id ? "border-green-500" : "border-gray-200 dark:border-gray-700"}`}
                            title={t(bg.labelKey)}
                          />
                        ))}
                      </div>
                    </div>

                    {/* Notifications */}
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-xs text-gray-600 dark:text-gray-300">{t("msg.notifications")}</span>
                      <button
                        onClick={toggleNotifications}
                        className={`w-10 h-5 rounded-full transition-colors ${chatNotifications ? "bg-green-500" : "bg-gray-300 dark:bg-gray-600"} relative`}
                      >
                        <span className={`block w-4 h-4 bg-white rounded-full absolute top-0.5 transition-transform ${chatNotifications ? "translate-x-5" : "translate-x-0.5"}`} />
                      </button>
                    </div>

                    {/* Font size slider */}
                    <div>
                      <div className="text-xs text-gray-600 dark:text-gray-300 mb-2">{t("msg.fontSize")} {chatFontSize}</div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-gray-400">0</span>
                        <input
                          type="range"
                          min={0}
                          max={10}
                          step={1}
                          value={chatFontSize}
                          onChange={(e) => changeFontSize(Number(e.target.value))}
                          className="flex-1 accent-green-600"
                        />
                        <span className="text-xs text-gray-400">10</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Pinned messages */}
            {messages.filter((m) => m.isPinned).length > 0 && (
              <div className="px-4 py-2 bg-amber-50 dark:bg-amber-900/20 border-b border-gray-100 dark:border-gray-800/30 text-xs text-amber-700 dark:text-amber-400">
                📌 {t("msg.pinned")} {messages.filter((m) => m.isPinned).map((m) => m.text.slice(0, 40) || `📎 ${t("chat2.file")}`).join(", ")}
              </div>
            )}

            {/* Messages */}
            <div
              ref={chatContainerRef}
              style={{ fontSize: `${12 + chatFontSize * 2}px` }}
              className={`flex-1 overflow-y-auto p-4 space-y-3 ${bgClass}`}
              onClick={() => { setContextMenu(null); setShowSettings(false); setUserContextMenu(null); }}
            >
              {shown.map((msg) => {
                const isMe = msg.senderId === myId;
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isMe ? "justify-end" : "justify-start"} group animate-[fadeIn_0.3s_ease-out] rounded-lg`}
                    onContextMenu={(e) => { if (msg.pending) { e.preventDefault(); return; } handleContextMenu(e, msg); }}
                    onPointerDown={(e) => { lastPointerType.current = e.pointerType; }}
                    onPointerEnter={(e) => { if (e.pointerType === "mouse" && !isTouchInteraction(e.pointerType)) setHoveredMsgId(msg.id); }}
                    onPointerLeave={(e) => { if (e.pointerType === "mouse") setHoveredMsgId((cur) => (cur === msg.id ? null : cur)); }}
                    onClick={(e) => {
                      if (!isTouchInteraction(lastPointerType.current)) return;
                      if (msg.isDeleted || msg.pending || isInteractiveTarget(e.target)) return;
                      if (window.getSelection()?.toString()) return; // selecting text, not tapping
                      setHoveredMsgId(null);
                      setSheetMsgId(msg.id);
                    }}
                    // Keyboard: focus a message and press Enter for the same sheet.
                    tabIndex={msg.isDeleted ? undefined : 0}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && e.key === "Enter" && !msg.isDeleted) { e.preventDefault(); setSheetMsgId(msg.id); }
                    }}
                  >
                    <div className="max-w-[75vw] sm:max-w-md">
                      {/* Reply preview */}
                      {msg.replyTo && !msg.isDeleted && (
                        <div
                          className={`text-[11px] px-3 py-1 mb-0.5 rounded-t-lg border-l-2 ${
                            isMe
                              ? "border-green-300 bg-green-700/50 text-green-100"
                              : "border-gray-300 bg-gray-200/50 dark:bg-gray-700/50 text-gray-600 dark:text-gray-300"
                          }`}
                        >
                          <span className="font-medium">{msg.replyTo.sender.displayName}</span>
                          <p className="truncate">{msg.replyTo.text.slice(0, 60)}</p>
                        </div>
                      )}
                      <div
                        style={{ padding: `${6 + chatFontSize * 1.5}px ${12 + chatFontSize * 2}px` }}
                        className={`rounded-2xl relative ${
                          msg.isDeleted
                            ? "bg-gray-100 dark:bg-gray-800 text-gray-400 dark:text-gray-500 italic"
                            : isMe
                            ? "bg-green-600 text-white rounded-br-sm"
                            : "bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 shadow-md rounded-bl-sm"
                        } ${msg.isPinned ? "ring-1 ring-amber-400" : ""} ${sheetMsgId === msg.id ? "ring-2 ring-green-400" : ""}`}
                      >
                        {!msg.isDeleted && renderFileAttachment(msg)}
                        {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}
                        {msg.isDeleted && <p className="whitespace-pre-wrap break-words">{t("msg.deleted")}</p>}
                        <div className={`flex items-center gap-1 mt-1 ${isMe ? "justify-end" : ""}`}>
                          {msg.isPinned && <span className="text-[10px]">📌</span>}
                          <span
                            className={`text-[10px] ${
                              isMe ? "text-green-200" : "text-gray-400 dark:text-gray-500"
                            }`}
                          >
                            {new Date(msg.createdAt).toLocaleTimeString(timeLocale, {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                          {msg.editedAt && !msg.isDeleted && (
                            <span className={`text-[10px] ${isMe ? "text-green-200" : "text-gray-400 dark:text-gray-500"}`}>{t("appui.chat.edited")}</span>
                          )}
                          {isMe && !msg.isDeleted && !msg.pending && (
                            <span className="text-[10px] text-green-200">✓✓</span>
                          )}
                          {msg.pending === "queued" && <span data-pending="queued" className="text-[10px] text-green-200" title={t("offline.pendingMark")}>{"\u{1F551}"}</span>}
                          {msg.pending === "failed" && msg.pendingId && (
                            <span data-pending="failed" className="text-[10px] text-red-200">
                              {"\u26A0\uFE0F"} {t("offline.failedMark")}{" "}
                              <button type="button" className="underline font-semibold" onClick={() => void retryItem(msg.pendingId!)}>{t("offline.retry")}</button>{" "}
                              <button type="button" className="underline font-semibold" onClick={() => void removeItem(msg.pendingId!)}>{t("offline.remove")}</button>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Reactions */}
                      {msg.reactions && Object.keys(msg.reactions).length > 0 && (
                        <div className={`flex gap-1 mt-1 flex-wrap ${isMe ? "justify-end" : ""}`}>
                          {Object.entries(msg.reactions).map(([emoji, users]) => (
                            <button
                              key={emoji}
                              onClick={() => reactToMessage(msg.id, emoji)}
                              className={`text-xs px-2.5 py-0.5 min-h-8 pointer-fine:min-h-0 pointer-fine:px-1.5 rounded-full border transition ${
                                (users as string[]).includes(myId || "")
                                  ? "bg-green-100 dark:bg-green-900/30 border-green-300 dark:border-green-700"
                                  : "bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700"
                              }`}
                            >
                              {emoji} {(users as string[]).length}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Quick reactions on mouse hover. The slot keeps its height (no layout shift) but the
                          buttons exist only while hovered — never invisible-but-tappable — and the slot is
                          dropped on touch devices, which use the tap-to-open action sheet instead. */}
                      {!msg.isDeleted && (
                        <div className={`flex gap-0.5 mt-1 min-h-4 pointer-coarse:hidden ${isMe ? "justify-end" : ""}`}>
                          {hoveredMsgId === msg.id && QUICK_REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              onClick={() => reactToMessage(msg.id, emoji)}
                              className="text-xs hover:scale-125 transition-transform"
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

            {/* Context Menu */}
            {contextMenu && (
              <div
                className="fixed bg-white dark:bg-gray-800 shadow-lg border dark:border-gray-700 rounded-lg py-1 z-50 min-w-[160px]"
                style={{ top: contextMenu.y, left: contextMenu.x }}
              >
                <button
                  onClick={() => { setReplyTo(contextMenu.msg); setContextMenu(null); }}
                  className="w-full text-left px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-700 dark:text-gray-200"
                >
                  ↩ {t("msg.reply")}
                </button>
                <button
                  onClick={() => { navigator.clipboard.writeText(contextMenu.msg.text); setContextMenu(null); }}
                  className="w-full text-left px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-700 dark:text-gray-200"
                >
                  📋 {t("msg.copy")}
                </button>
                <button
                  onClick={() => { setNewText(`> ${contextMenu.msg.sender.displayName}: ${contextMenu.msg.text}\n\n`); setContextMenu(null); }}
                  className="w-full text-left px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-700 dark:text-gray-200"
                >
                  💬 {t("msg.quote")}
                </button>
                <button
                  onClick={() => { pinMessage(contextMenu.msg.id); setContextMenu(null); }}
                  className="w-full text-left px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-700 dark:text-gray-200"
                >
                  {contextMenu.msg.isPinned ? `📌 ${t("msg.unpin")}` : `📌 ${t("msg.pin")}`}
                </button>
                {contextMenu.msg.senderId === myId && !contextMenu.msg.isDeleted && contextMenu.msg.text.trim() && (
                  <button
                    onClick={() => { startEdit(contextMenu.msg); setContextMenu(null); }}
                    className="w-full text-left px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-700 dark:text-gray-200"
                  >
                    ✏️ {t("common.edit")}
                  </button>
                )}
                {contextMenu.msg.senderId === myId && !contextMenu.msg.isDeleted && (
                  <button
                    onClick={() => { deleteMessage(contextMenu.msg.id); setContextMenu(null); }}
                    className="w-full text-left px-4 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-gray-100 dark:hover:bg-gray-700"
                  >
                    🗑 {t("msg.delete")}
                  </button>
                )}
              </div>
            )}

            {/* Action sheet (touch / keyboard) */}
            {(() => {
              const sel = sheetMsgId ? messages.find((m) => m.id === sheetMsgId) : null;
              if (!sel || sel.isDeleted) return null;
              const close = () => setSheetMsgId(null);
              const actions: SheetAction[] = [
                { key: "reply", label: t("msg.reply"), icon: <span>↩</span>, onSelect: () => { setReplyTo(sel); close(); } },
                { key: "copy", label: t("msg.copy"), icon: <span>📋</span>, onSelect: () => { navigator.clipboard.writeText(sel.text); close(); } },
                { key: "quote", label: t("msg.quote"), icon: <span>💬</span>, onSelect: () => { setNewText(`> ${sel.sender.displayName}: ${sel.text}\n\n`); close(); } },
                { key: "pin", label: sel.isPinned ? t("msg.unpin") : t("msg.pin"), icon: <span>📌</span>, onSelect: () => { pinMessage(sel.id); close(); } },
              ];
              if (sel.senderId === myId && sel.text.trim()) {
                actions.push({ key: "edit", label: t("common.edit"), icon: <span>✏️</span>, onSelect: () => { startEdit(sel); close(); } });
              }
              if (sel.senderId === myId) {
                actions.push({ key: "delete", label: t("msg.delete"), icon: <span>🗑</span>, danger: true, onSelect: () => { deleteMessage(sel.id); close(); } });
              }
              return (
                <MessageActionSheet
                  key={sel.id}
                  author={sel.sender.displayName}
                  preview={sel.text.slice(0, 80)}
                  reactions={QUICK_REACTIONS}
                  mine={Object.entries(sel.reactions || {}).filter(([, ids]) => (ids as string[]).includes(myId || "")).map(([e]) => e)}
                  reactionLabel={t("chat2.reaction")}
                  closeLabel={t("common.cancel")}
                  actions={actions}
                  onReact={(emoji) => { reactToMessage(sel.id, emoji); close(); }}
                  onClose={close}
                />
              );
            })()}

            {/* Edit preview */}
            {editMsg && (
              <div className="px-4 py-2 border-t border-gray-100 dark:border-gray-800/30 bg-gray-50 dark:bg-gray-800 flex items-center gap-2">
                <div className="flex-1 border-l-2 border-amber-500 pl-3">
                  <div className="text-xs font-medium text-amber-600 dark:text-amber-400">{t("chat2.editingMessage")}</div>
                  <div className="text-xs text-gray-500 dark:text-gray-400 truncate">{editMsg.text.slice(0, 80)}</div>
                </div>
                <button onClick={() => { setEditMsg(null); setNewText(""); }} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300" title={t("common.cancel")}>
                  ✕
                </button>
              </div>
            )}

            {/* Reply preview */}
            {!editMsg && replyTo && (
              <div className="px-4 py-2 border-t border-gray-100 dark:border-gray-800/30 bg-gray-50 dark:bg-gray-800 flex items-center gap-2">
                <div className="flex-1 border-l-2 border-green-500 pl-3">
                  <div className="text-xs font-medium text-green-600 dark:text-green-400">
                    {replyTo.sender.displayName}
                  </div>
                  <div className="text-xs text-gray-500 dark:text-gray-400 truncate">
                    {replyTo.text.slice(0, 80) || `📎 ${t("chat2.file")}`}
                  </div>
                </div>
                <button onClick={() => setReplyTo(null)} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
                  ✕
                </button>
              </div>
            )}

            {/* Emoji Picker */}
            {showEmoji && (
              <div className="border-t border-gray-100 dark:border-gray-800/30 bg-white dark:bg-gray-900 px-4 py-3">
                <div className="flex gap-2 mb-2">
                  {EMOJI_CATEGORIES.map((cat, i) => (
                    <button
                      key={cat.name}
                      onClick={() => setEmojiCategory(i)}
                      className={`text-xs px-3 py-1 rounded-full transition ${
                        emojiCategory === i
                          ? "bg-green-600 text-white"
                          : "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700"
                      }`}
                    >
                      {t(cat.labelKey)}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-6 sm:grid-cols-10 gap-1 max-h-[120px] overflow-y-auto">
                  {EMOJI_CATEGORIES[emojiCategory].emojis.map((emoji, i) => (
                    <button
                      key={`${emoji}-${i}`}
                      onClick={() => setNewText(prev => prev + emoji)}
                      className="text-xl hover:scale-125 transition-transform p-1 text-center"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Pending attachment preview */}
            {pendingAttachment && (
              <div className="bg-gray-50 dark:bg-gray-800 border-t border-gray-100 dark:border-gray-800/30 px-4 py-2 flex items-center gap-2">
                {pendingAttachment.fileType === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={pendingAttachment.url} alt="" className="w-10 h-10 rounded object-cover shrink-0" />
                ) : (
                  <span className="shrink-0 text-gray-400">📎</span>
                )}
                <div className="flex-1 min-w-0 text-sm text-gray-600 dark:text-gray-300 truncate">{pendingAttachment.name}</div>
                <button
                  type="button"
                  onClick={() => setPendingAttachment(null)}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 shrink-0 p-1"
                  title={t("chat2.removeAttachment")}
                >
                  ✕
                </button>
              </div>
            )}

            {/* Input */}
            <form onSubmit={sendMessage} className="border-t border-gray-100 dark:border-gray-800/30 px-4 py-3 flex gap-2 items-center">
              {/* File upload */}
              {!editMsg && <AttachMenu
                onFile={uploadAttachment}
                uploading={uploading}
                title={t("msg.attachFile")}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 p-2 shrink-0 disabled:opacity-50 transition"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
              </AttachMenu>}

              <ComposerInput
                ref={composerRef}
                value={newText}
                onChange={setNewText}
                onSubmit={() => sendMessage({ preventDefault() {} } as React.FormEvent)}
                onFile={uploadAttachment}
                placeholder={replyTo ? t("msg.replyTo") : t("msg.writeMessage")}
                className="flex-1 px-4 py-2.5 border rounded-[20px] focus:ring-2 focus:ring-green-500 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-100"
              />

              {/* Emoji toggle */}
              <button
                type="button"
                onClick={() => setShowEmoji(!showEmoji)}
                className={`p-2 shrink-0 transition ${showEmoji ? "text-green-600" : "text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"}`}
                title={t("msg.emoji")}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/></svg>
              </button>

              <button
                type="submit"
                aria-label={t("report.send")}
                disabled={sending || uploading || (!newText.trim() && !pendingAttachment)}
                className="w-10 h-10 rounded-full bg-green-600 text-white flex items-center justify-center hover:bg-green-700 transition disabled:opacity-50 shrink-0"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/></svg>
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-gray-400 dark:text-gray-500">
            {t("chat2.selectDialog")}
          </div>
        )}
      </div>

      {/* New Chat Modal */}
      {showNewChat && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => { setShowNewChat(false); setAllChatUsers([]); }}>
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-4 sm:p-6 w-[90vw] sm:w-96 max-h-[70vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold dark:text-gray-100">{t("msg.newChatTitle")}</h3>
              <button onClick={() => { setShowNewChat(false); setAllChatUsers([]); }} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-xl">
                ✕
              </button>
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("msg.searchUsers")}
              className="w-full px-4 py-2 border dark:border-gray-700 rounded-lg text-sm focus:ring-2 focus:ring-green-500 focus:outline-none dark:bg-gray-700 dark:text-gray-100 dark:placeholder-gray-400 mb-3"
              autoFocus
            />
            <div className="flex-1 overflow-y-auto space-y-1">
              {(() => {
                const filtered = allChatUsers.filter((u) =>
                  searchQuery.length === 0 || u.displayName.toLowerCase().includes(searchQuery.toLowerCase())
                );
                if (allChatUsers.length === 0) {
                  return <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-4">...</p>;
                }
                if (filtered.length === 0) {
                  return <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-4">{t("msg.noUsersFound")}</p>;
                }
                return filtered.map((user) => (
                  <button
                    key={user.id}
                    onClick={() => startNewChat(user.id)}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition text-left"
                  >
                    <div className="w-9 h-9 rounded-full bg-green-100 dark:bg-green-900/40 flex items-center justify-center text-green-600 dark:text-green-400 font-bold text-sm shrink-0 overflow-hidden">
                      {user.avatarUrl ? (
                        <img src={user.avatarUrl} alt="" className="w-full h-full object-cover" />
                      ) : (
                        user.displayName[0]
                      )}
                    </div>
                    <span className="text-sm font-medium dark:text-gray-100">{user.displayName}</span>
                  </button>
                ));
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Add Contact Modal with Search */}
      {showAddContact && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowAddContact(false)}>
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-4 sm:p-6 w-[90vw] sm:w-[440px] max-h-[70vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold dark:text-gray-100">{t("msg.addContactTitle")}</h3>
              <button onClick={() => setShowAddContact(false)} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-xl">
                ✕
              </button>
            </div>
            <input
              type="text"
              value={contactFilter}
              onChange={(e) => setContactFilter(e.target.value)}
              placeholder={t("msg.searchByName")}
              className="w-full px-4 py-2 border dark:border-gray-700 rounded-lg text-sm focus:ring-2 focus:ring-green-500 focus:outline-none dark:bg-gray-700 dark:text-gray-100 dark:placeholder-gray-400 mb-3"
              autoFocus
            />
            <div className="flex-1 overflow-y-auto space-y-1">
              {filteredDmUsers.length === 0 && (
                <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-4">
                  {contactFilter ? t("msg.noUsersFound") : t("msg.noUsers")}
                </p>
              )}
              {filteredDmUsers.map((user) => (
                <div
                  key={user.id}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition"
                >
                  <div className="w-9 h-9 rounded-full bg-green-100 dark:bg-green-900/40 flex items-center justify-center text-green-600 dark:text-green-400 font-bold text-sm shrink-0 overflow-hidden">
                    {user.avatarUrl ? (
                      <img src={user.avatarUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      user.displayName[0]
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium dark:text-gray-100 truncate">
                      {user.displayName}
                    </div>
                    {user.fomoId && (
                      <div className="text-xs text-gray-400 dark:text-gray-500 truncate">
                        #{user.fomoId}
                      </div>
                    )}
                  </div>
                  <button
                    onClick={() => addContactFromList(user.id)}
                    className="text-xs bg-green-600 text-white px-3 py-1.5 rounded-lg hover:bg-green-700 transition shrink-0"
                  >
                    {t("msg.add")}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* User context menu (right-click on contact/chat) */}
      {userContextMenu && (
        <div
          className="fixed inset-0 z-50"
          onClick={() => setUserContextMenu(null)}
          onContextMenu={(e) => { e.preventDefault(); setUserContextMenu(null); }}
        >
          <div
            className="absolute bg-white dark:bg-gray-800 rounded-xl shadow-lg border dark:border-gray-700 py-1 w-48"
            style={{ left: userContextMenu.x, top: userContextMenu.y }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-3 py-2 text-xs font-medium text-gray-400 dark:text-gray-500 truncate border-b border-gray-100 dark:border-gray-800/30">
              {userContextMenu.userName}
            </div>
            <button
              onClick={() => toggleFavorite(userContextMenu.userId)}
              className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 dark:text-gray-200 flex items-center gap-2"
            >
              {favorites.includes(userContextMenu.userId) ? (
                <><span className="text-amber-400">★</span> {t("msg.removeFav")}</>
              ) : (
                <><span className="text-gray-300">☆</span> {t("msg.addFav")}</>
              )}
            </button>
            {userContextMenu.convId && (
              <>
                <button
                  onClick={() => { togglePinChat(userContextMenu.convId!); setUserContextMenu(null); }}
                  className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 dark:text-gray-200 flex items-center gap-2"
                >
                  {pinnedChats.includes(userContextMenu.convId) ? (
                    <>📌 {t("msg.unpin")}</>
                  ) : (
                    <>📌 {t("msg.pin")}{pinnedChats.length >= 5 ? ` (${t("msg.max5")})` : ""}</>
                  )}
                </button>
                <button
                  onClick={() => { toggleMuteChat(userContextMenu.convId!); setUserContextMenu(null); }}
                  className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 dark:text-gray-200 flex items-center gap-2"
                >
                  {mutedChats.includes(userContextMenu.convId) ? (
                    <>🔔 {t("msg.enableNotif")}</>
                  ) : (
                    <>🔕 {t("msg.disableNotif")}</>
                  )}
                </button>
              </>
            )}
            <button
              onClick={() => { removeContact(userContextMenu.userId); setUserContextMenu(null); }}
              className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-red-500 dark:text-red-400 flex items-center gap-2"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
              {t("msg.delete")}
            </button>
            <button
              onClick={() => { /* TODO: block user */ setUserContextMenu(null); }}
              className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-red-600 dark:text-red-400 flex items-center gap-2"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/></svg>
              {t("msg.block")}
            </button>
          </div>
        </div>
      )}
    </div>
    </div>
  );
}
