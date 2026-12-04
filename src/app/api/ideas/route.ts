import { NextRequest, NextResponse } from "next/server";
import { chartIdeaText } from "@/lib/chart/publish";
import { resolveIdeaAsset } from "@/lib/idea-asset-server";
import { cleanTicker } from "@/lib/fomo-ideas";
import { recentIdeaIds } from "@/lib/idea-recency";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod/v4";
import { recalculateRating } from "@/lib/rating";
import { notifyFollowers, notifyChannelSubscribers } from "@/lib/notifications";
import { notifyChannelTelegramSubscribers } from "@/lib/telegram";
import { imageUrlsFromAttachments, toPlainText } from "@/lib/notify-text";
import { getT } from "@/lib/i18n/server";
import { rateLimit } from "@/lib/rate-limit";
import { familyOfTariff, familiesFor } from "@/lib/tariff-plans";

// ---------- GET: List ideas ----------

const ideaSelect = {
  id: true,
  title: true,
  preview: true,
  isPaid: true,
  price: true,
  acceptDonations: true,
  viewCount: true,
  createdAt: true,
  editedAt: true,
  tariffId: true,
  moderationStatus: true,
  author: {
    select: {
      id: true,
      displayName: true,
      fomoId: true,
      rating: true,
      avatarUrl: true,
      donationCard: true,
      sbpQrUrl: true,
    },
  },
  instruments: {
    select: {
      instrument: {
        select: {
          id: true,
          name: true,
          slug: true,
          ticker: true,
          asset: { select: { slug: true, name: true } },
        },
      },
    },
  },
  votes: {
    select: { value: true, userId: true },
  },
  isPinned: true,
  _count: {
    select: { comments: { where: { isDeleted: false } } },
  },
};

/** Placeholders sent instead of the title / preview of a channel post the viewer may not read (the card shows them blurred, behind the lock). */
const LOCKED_TITLE = "••••••••••";
const LOCKED_PREVIEW = "•••••••• •••••• ••••••••";

/**
 * Which channel posts a viewer may read: everything for an admin, the viewer's own posts, posts of a channel they hold an active
 * subscription to (any plan of it) and — as before — every channel of an author they hold an old author-wide subscription to.
 */
async function channelReadAccess(userId: string | undefined, role: string | undefined) {
  const none = { all: false, tariffIds: new Set<string>(), authorIds: new Set<string>() };
  if (!userId) return none;
  if (role === "ADMIN" || role === "OWNER") return { ...none, all: true };
  const subs = await prisma.subscription.findMany({
    where: { subscriberId: userId, status: "active", endDate: { gt: new Date() } },
    select: { authorId: true, tariffId: true },
  });
  const authorIds = new Set(subs.filter((s) => !s.tariffId).map((s) => s.authorId));
  const families = await familiesFor(prisma, subs.map((s) => s.tariffId));
  const tariffIds = new Set<string>();
  for (const f of families.values()) for (const id of f) tariffIds.add(id);
  return { all: false, tariffIds, authorIds };
}

export async function GET(request: NextRequest) {
  const session = await auth();
  const userId = session?.user?.id;
  const access = await channelReadAccess(userId, (session?.user as { role?: string } | undefined)?.role);
  const { searchParams } = new URL(request.url);

  // Filters, sorting and pagination apply the same way whether or not the
  // visitor is logged in. Guests used to get an unconditional 5 most-recent
  // ideas with every query param silently ignored — isPaid, instrumentId,
  // search, sortBy, page, all of it — so the paid/free toggle (and the entire
  // feed for anyone browsing via "Продолжить без регистрации") did nothing
  // for a guest. The only thing that legitimately differs per session is
  // userVote, which is null with no userId to match against.
  const instrumentId = searchParams.get("instrumentId");
  const instrumentSlug = searchParams.get("instrumentSlug");
  const assetSlug = searchParams.get("assetSlug");
  const dateFrom = searchParams.get("dateFrom");
  const dateTo = searchParams.get("dateTo");
  const search = searchParams.get("search");
  // "Моя доска" (personal feed) passes several authors at once, comma-joined
  // — every other caller still passes zero or one, so this stays a drop-in
  // superset of the old single-authorId behavior.
  const authorIdParam = searchParams.get("authorId");
  const authorIds = authorIdParam ? authorIdParam.split(",").filter(Boolean) : [];
  const sortByParam = searchParams.get("sortBy") || "date";
  const sortOrderParam = (searchParams.get("sortOrder") || "desc") as "asc" | "desc";
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") ?? "20", 10)));

  const where: Record<string, unknown> = {};
  const assetTicker = searchParams.get('assetTicker');
  let terminalAsset: Awaited<ReturnType<typeof resolveIdeaAsset>> = null;
  if (assetTicker !== null) {
    const ticker = cleanTicker(assetTicker), altRaw = searchParams.get('alt'), alt = altRaw ? cleanTicker(altRaw) : null;
    const source = searchParams.get('source') ?? '';
    if (!ticker || (altRaw && !alt) || !/^(?:moex|bybit|binance|forex|instaforex|yahoo|fmp|databento|twelvedata)?$/.test(source)) return NextResponse.json({ error: 'Invalid instrument' }, { status: 400 });
    terminalAsset = await resolveIdeaAsset(ticker, source, alt);
    if (!terminalAsset) return NextResponse.json({ data: [], page, limit, total: 0, totalPages: 0, asset: null });
    where.instruments = { some: { OR: [
      ...(terminalAsset.slugs.length ? [{ instrument: { asset: { slug: { in: terminalAsset.slugs } } } }] : []),
      ...(terminalAsset.ids.length ? [{ instrumentId: { in: terminalAsset.ids } }] : []),
    ] } };
  } else if (instrumentId) {
    where.instruments = {
      some: { instrumentId },
    };
  } else if (assetSlug) {
    // Match any instrument tied to this Asset — collapses all exchange-specific
    // instruments (e.g. NG@CME + NG@MOEX + NATGAS) into a single "Газ" filter.
    where.instruments = {
      some: { instrument: { asset: { slug: assetSlug } } },
    };
  } else if (instrumentSlug) {
    where.instruments = {
      some: { instrument: { slug: instrumentSlug } },
    };
  }
  if (dateFrom || dateTo) {
    const createdAt: Record<string, Date> = {};
    if (dateFrom) createdAt.gte = new Date(dateFrom);
    if (dateTo) createdAt.lte = new Date(dateTo);
    where.createdAt = createdAt;
  }
  if (search) {
    where.OR = [
      { title: { contains: search, mode: "insensitive" } },
      { preview: { contains: search, mode: "insensitive" } },
    ];
  }
  if (authorIds.length === 1) {
    where.authorId = authorIds[0];
  } else if (authorIds.length > 1) {
    where.authorId = { in: authorIds };
  }

  // Archived ideas (author self-declutter) are excluded from every normal
  // feed view — a dedicated filter opts into seeing only those instead. The
  // one exception is an author browsing their own idea list (profile "Мои
  // идеи"), which needs every status visible so they can find and unarchive.
  const statusParam = searchParams.get("status");
  const isOwnIdeaList = authorIds.length === 1 && authorIds[0] === session?.user?.id;
  if (statusParam === "archived") {
    where.moderationStatus = "archived";
  } else if (!isOwnIdeaList) {
    where.moderationStatus = "published";
  }

  // Посты закрытых каналов (Idea.tariffId, 13.09.2026) живут в своём канале.
  // channelId — лента канала: его посты плюс старые платные идеи автора без
  // канала (до 13.09 канал показывал все платные идеи автора — их не прячем).
  // Без channelId и authorId это общая лента: постов каналов в ней нет.
  // Профиль автора (authorId) показывает всё, закрытое остаётся закрытым.
  const channelId = searchParams.get("channelId");
  // "Моя доска" (personal feed): the channels you're subscribed to are
  // pinned as channels, not merged post-by-post into the feed (see
  // src/app/(main)/feed/page.tsx) — so its regular post list explicitly
  // excludes channel-tariff posts even though it passes multiple authorIds.
  const excludeChannelPosts = searchParams.get("excludeChannelPosts") === "1";
  if (channelId) {
    const tariff = await prisma.subscriptionTariff.findUnique({
      where: { id: channelId },
      select: { authorId: true, archivedAt: true },
    });
    // A closed channel (archivedAt) keeps its posts hidden: only the author still sees them.
    if (!tariff || (tariff.archivedAt && tariff.authorId !== session?.user?.id)) {
      return NextResponse.json({ data: [], page, limit, total: 0, totalPages: 0 });
    }
    // Posts live on the channel row; a subscription may sit on any plan (tariff-plans.ts) — and a post written before the
    // plans were merged into the channel may still point at a plan row.
    const channelFamily = await familyOfTariff(prisma, channelId);
    where.AND = [
      {
        OR: [
          { tariffId: { in: channelFamily } },
          { authorId: tariff.authorId, isPaid: true, tariffId: null },
        ],
      },
    ];
  } else if (authorIds.length === 0 || excludeChannelPosts) {
    where.tariffId = null;
  }
  // Everywhere except the channel's own page (where the post shows up as a locked card) a channel post the viewer may not read
  // is not listed at all — not even its title: author profile, instrument pages, search, "my ideas" of someone else.
  if (!channelId && !access.all) {
    const open: Record<string, unknown>[] = [{ tariffId: null }];
    if (userId) open.push({ authorId: userId });
    if (access.tariffIds.size > 0) open.push({ tariffId: { in: [...access.tariffIds] } });
    if (access.authorIds.size > 0) open.push({ authorId: { in: [...access.authorIds] } });
    where.AND = [...(Array.isArray(where.AND) ? where.AND : []), { OR: open }];
  }

  // Paid/free filter
  const isPaidParam = searchParams.get("isPaid");
  if (isPaidParam === "true") {
    where.isPaid = true;
  } else if (isPaidParam === "false") {
    where.isPaid = false;
  }

  // Dynamic sorting
  let orderBy: Record<string, unknown>;
  switch (sortByParam) {
    case "rating":
      orderBy = { author: { rating: sortOrderParam } };
      break;
    case "alphabet":
      orderBy = { title: sortOrderParam };
      break;
    case "date":
    default:
      orderBy = { createdAt: sortOrderParam };
      break;
  }

  // The top K by max(createdAt, editedAt) is contained in the union of the top K of each timestamp.
  // Fetch only small metadata candidates, then full cards for this page; all visibility filters remain applied.
  const recentPage = async () => {
    const skip=(page-1)*limit,take=skip+limit;
    const select={id:true,createdAt:true,editedAt:true,isPinned:true,pinnedAt:true} as const;
    const pinOrder=[{isPinned:"desc" as const},{pinnedAt:"desc" as const}];
    const [created,edited]=await Promise.all([
      prisma.idea.findMany({where,select,orderBy:[...pinOrder,{createdAt:"desc"},{id:"desc"}],take}),
      prisma.idea.findMany({where:{AND:[where,{editedAt:{not:null}}]},select,orderBy:[...pinOrder,{editedAt:"desc"},{createdAt:"desc"},{id:"desc"}],take}),
    ]);
    const ids=recentIdeaIds(created,edited,skip,limit);
    if(!ids.length)return [];
    const cards=await prisma.idea.findMany({where:{AND:[where,{id:{in:ids}}]},select:ideaSelect});
    const rank=new Map(ids.map((id,index)=>[id,index]));
    return cards.sort((a,b)=>rank.get(a.id)!-rank.get(b.id)!);
  };
  const recentSort=sortOrderParam==="desc" && sortByParam!=="rating" && sortByParam!=="alphabet";
  const [ideas, total] = await Promise.all([
    recentSort ? recentPage() : prisma.idea.findMany({
      where,
      // Pinned posts (channel view only — never set elsewhere) always float
      // to the top, newest pin first; everything else keeps the requested order.
      orderBy: [{ isPinned: "desc" }, { pinnedAt: "desc" }, orderBy],
      skip: (page - 1) * limit,
      take: limit,
      select: ideaSelect,
    }),
    prisma.idea.count({ where }),
  ]);

  // Channel posts carry the trade details (entry / stop / take) in `content`,
  // which the card used to hide behind a click. Hand it to the list only for
  // viewers who can open the post — its author, or an active subscriber of
  // this channel (or a legacy author-wide subscription), same rule as
  // /api/ideas/[id]. Everyone else gets a locked placeholder instead of the title / preview / tickers.
  const canRead = (i: { tariffId: string | null; author: { id: string } }) =>
    !i.tariffId ||
    access.all ||
    i.author.id === userId ||
    access.tariffIds.has(i.tariffId) ||
    access.authorIds.has(i.author.id);
  const lockedIds = new Set(ideas.filter((i) => !canRead(i)).map((i) => i.id));
  const contentById = new Map<string, string>();
  const channelIdeas = ideas.filter((i) => i.tariffId);
  if (userId && channelIdeas.length > 0) {
    const readable = channelIdeas.filter(canRead);
    if (readable.length > 0) {
      const rows = await prisma.idea.findMany({
        where: { id: { in: readable.map((i) => i.id) } },
        select: { id: true, content: true, preview: true, attachments: true },
      });
      for (const r of rows) contentById.set(r.id, chartIdeaText(r));
    }
  }

  return NextResponse.json({
    ...(assetTicker !== null ? { asset: terminalAsset } : {}),
    data: ideas.map((idea) => ({
      ...(contentById.has(idea.id) ? { content: contentById.get(idea.id) } : {}),
      id: idea.id,
      title: lockedIds.has(idea.id) ? LOCKED_TITLE : idea.title,
      preview: lockedIds.has(idea.id) ? LOCKED_PREVIEW : idea.preview,
      isPaid: idea.isPaid,
      price: idea.price,
      acceptDonations: idea.acceptDonations,
      viewCount: idea.viewCount,
      commentCount: idea._count.comments,
      isPinned: idea.isPinned,
      createdAt: idea.createdAt,
      editedAt: idea.editedAt,
      moderationStatus: idea.moderationStatus,
      channelId: idea.tariffId,
      author: idea.author,
      instruments: lockedIds.has(idea.id) ? [] : idea.instruments.map((ii) => ii.instrument),
      voteScore: idea.votes.reduce((sum, v) => sum + v.value, 0),
      userVote: userId ? idea.votes.find((v) => v.userId === userId)?.value ?? null : null,
    })),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  });
}

// ---------- POST: Create idea ----------

const attachmentSchema = z.object({
  url: z.string(),
  name: z.string(),
});

const createIdeaSchema = z.object({
  title: z.string().min(1).max(300),
  preview: z.string().min(1).max(1000),
  content: z.string().min(1),
  isPaid: z.boolean(),
  // 0 присылает форма поста в канал: у поста канала нет цены, его открывает
  // подписка. Для обычной платной идеи цена > 0 проверяется ниже.
  price: z.number().nonnegative().optional(),
  acceptDonations: z.boolean().optional(),
  // Форма поста в канал не показывает выбор инструмента — для канала список
  // может быть пустым, для обычной идеи нужен хотя бы один (проверка ниже).
  instrumentIds: z.array(z.string()),
  attachments: z.array(attachmentSchema).optional(),
  channelId: z.string().optional(),
  // Author explicitly picked "Общее" in the instrument picker — a post with
  // no ticker (site news, a feature announcement) — instead of just having
  // forgotten to tag one. Only meaningful when instrumentIds is empty.
  general: z.boolean().optional(),
});

interface PaidTier {
  min: number;
  max: number;
  maxPaid: number; // -1 means unlimited
}

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if ((session.user as any).status !== "APPROVED") {
    return NextResponse.json(
      { error: "Only approved users can create ideas" },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = createIdeaSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", details: parsed.error.issues },
      { status: 400 }
    );
  }

  const { title, preview, content, isPaid, price, acceptDonations, instrumentIds, attachments, channelId, general } = parsed.data;

  if (!channelId && !general && instrumentIds.length === 0) {
    const { t } = await getT();
    return NextResponse.json({ error: t("notif.err.pickInstrument") }, { status: 400 });
  }

  if (isPaid && !channelId && (price === undefined || price <= 0)) {
    return NextResponse.json(
      { error: "Price is required for paid ideas" },
      { status: 400 }
    );
  }

  const userId = session.user.id;

  // Пост в канал (13.09.2026): канал обязан принадлежать автору поста. Такой
  // пост — не продаваемая идея: он платный (закрыт), без цены и без лимитов
  // платных идей по рейтингу — его открывает подписка на канал.
  let tariffId: string | null = null;
  if (channelId) {
    const found = await prisma.subscriptionTariff.findUnique({
      where: { id: channelId },
      select: { id: true, authorId: true, parentId: true, archivedAt: true },
    });
    // Posts always belong to the CHANNEL (the root row), also when the id of one of its plans is passed.
    const tariff = found?.parentId
      ? await prisma.subscriptionTariff.findUnique({ where: { id: found.parentId }, select: { id: true, authorId: true, parentId: true, archivedAt: true } })
      : found;
    if (!tariff || tariff.authorId !== userId || tariff.archivedAt) {
      const { t } = await getT();
      return NextResponse.json(
        { error: t("notif.err.channelNotOwned") },
        { status: 403 }
      );
    }
    tariffId = tariff.id;
  }

  // Free ideas had no ceiling at all — one account could flood the whole feed.
  // Paid ones are additionally capped by the rating tiers below.
  const postLimit = await rateLimit(`idea:${userId}`, 10, 60 * 60 * 1000);
  if (!postLimit.allowed) {
    const { t } = await getT();
    return NextResponse.json(
      { error: t("notif.err.ideaFlood") },
      { status: 429 }
    );
  }

  // Bans take effect now, not whenever the session token next refreshes.
  const poster = await prisma.user.findUnique({
    where: { id: userId },
    select: { status: true },
  });
  if (!poster || poster.status === "BANNED") {
    const { t } = await getT();
    return NextResponse.json({ error: t("notif.err.accountBanned") }, { status: 403 });
  }

  // If paid idea, check rating tiers and weekly limit (посты канала — не продажа)
  if (isPaid && !tariffId) {
    const author = await prisma.user.findUnique({
      where: { id: userId },
      select: { rating: true },
    });

    if (!author) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const config = await prisma.ratingConfig.findFirst({
      where: { id: "singleton" },
    });

    if (!config) {
      return NextResponse.json({ error: "Rating config not found" }, { status: 500 });
    }

    const tiers = config.paidTiers as unknown as PaidTier[];
    const authorRating = Number(author.rating);

    // Highest tier the author has reached. A plain `rating >= min && < max`
    // scan left rating 10 matching nothing (the top tier ends at 10), which
    // locked the maximum-rated authors out of paid ideas entirely.
    const tier = [...tiers]
      .sort((a, b) => a.min - b.min)
      .filter((t) => authorRating >= t.min)
      .pop();

    if (!tier || tier.maxPaid === 0) {
      return NextResponse.json(
        { error: "Your rating does not allow publishing paid ideas" },
        { status: 403 }
      );
    }

    // Check weekly limit (maxPaid = -1 means unlimited)
    if (tier.maxPaid > 0) {
      const oneWeekAgo = new Date();
      oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);

      const paidCountThisWeek = await prisma.idea.count({
        where: {
          authorId: userId,
          isPaid: true,
          createdAt: { gte: oneWeekAgo },
        },
      });

      if (paidCountThisWeek >= tier.maxPaid) {
        return NextResponse.json(
          { error: `Weekly paid idea limit reached (${tier.maxPaid})` },
          { status: 429 }
        );
      }
    }
  }

  // Validate instruments exist
  const instruments = await prisma.instrument.findMany({
    where: { id: { in: instrumentIds } },
    select: { id: true },
  });

  if (instruments.length !== instrumentIds.length) {
    return NextResponse.json(
      { error: "One or more instrument IDs are invalid" },
      { status: 400 }
    );
  }

  // Auto-add related instruments
  const relatedRecords = await prisma.instrumentRelation.findMany({
    where: { instrumentId: { in: instrumentIds } },
    select: { relatedId: true },
  });
  const allInstrumentIds = [...new Set([...instrumentIds, ...relatedRecords.map(r => r.relatedId)])];

  const idea = await prisma.idea.create({
    data: {
      title,
      preview,
      content,
      isPaid: tariffId ? true : isPaid,
      price: tariffId ? null : (isPaid ? price : null),
      acceptDonations: !tariffId && !isPaid ? (acceptDonations ?? false) : false,
      attachments: attachments && attachments.length > 0 ? attachments : undefined,
      authorId: userId,
      tariffId,
      instruments: {
        create: allInstrumentIds.map((instrumentId) => ({ instrumentId })),
      },
    },
    select: {
      id: true,
      title: true,
      preview: true,
      isPaid: true,
      price: true,
      createdAt: true,
      tariffId: true,
    },
  });

  // Update lastPublishedAt and recalculate rating
  await prisma.user.update({
    where: { id: userId },
    data: { lastPublishedAt: new Date() },
  });

  await recalculateRating(userId);

  // Notify followers about new idea
  const author = await prisma.user.findUnique({
    where: { id: userId },
    select: { displayName: true },
  });
  // Полный текст для e-mail / Telegram (колокольчик и push остаются короткими). Кто имеет право
  // его читать — решают получатели ниже: подписчики канала (читают пост по определению),
  // фолловеры (для платной идеи — только с активной подпиской на автора, см. notifyFollowers).
  const fullText = toPlainText(content);
  const images = imageUrlsFromAttachments(attachments);
  // Пост канала — для подписчиков канала, не для всех фолловеров автора.
  if (author && !tariffId) {
    await notifyFollowers(
      userId,
      "new_idea",
      { key: "notif.newIdea.title", vars: { name: author.displayName } },
      title,
      `/ideas/${idea.id}`,
      { fullText, author: author.displayName, images, paywalled: idea.isPaid }
    );
  } else if (tariffId) {
    const channel = await prisma.subscriptionTariff.findUnique({ where: { id: tariffId }, select: { name: true } });
    await notifyChannelSubscribers(
      tariffId,
      [userId],
      { key: "notif.channelPost.title", vars: { channel: channel?.name ?? { key: "notif.fallback.channel" } } },
      title,
      `/ideas/${idea.id}`,
      "channel_post",
      { fullText, author: author?.displayName, images }
    ).catch(() => {});
    await notifyChannelTelegramSubscribers(
      tariffId,
      // Raw vars: telegram.ts escapes them per recipient.
      { key: "notif.tg.newSetup", vars: { title, preview, url: `https://fomo.spot/ideas/${idea.id}` } },
      // notifyChannelSubscribers above already delivers this event via Notification settings.
      {
        dedupeEvent: "new_post_in_subscribed_channel",
        rich: { title: { key: "notif.tg.newSetupHead", vars: { title } }, author: author?.displayName, fullText, link: `/ideas/${idea.id}`, images },
      }
    ).catch(() => {});
  }

  return NextResponse.json(idea, { status: 201 });
}
