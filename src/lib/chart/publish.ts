/** The chart picture stays in memory until the author explicitly publishes it. */
export interface ChartIdeaDraft {
  image: string;
  ticker: string;
  dataTicker: string;
  name: string;
  source: string;
  interval: string;
}

export const CHART_PUBLISH_ORIGIN = "https://fomo.spot";
export const CHART_PUBLISH_MAX_IMAGE = 10 * 1024 * 1024;
export const CHART_PUBLISH_CHANNEL = "fomo:chart-publish:v1";

export function validChartDraft(value: unknown): value is ChartIdeaDraft {
  if (!value || typeof value !== "object") return false;
  const d = value as Record<string, unknown>;
  return ["ticker", "dataTicker", "name", "source", "interval"].every((key) =>
    typeof d[key] === "string" && d[key].length > 0 && d[key].length <= 200,
  ) && typeof d.image === "string" && d.image.length < CHART_PUBLISH_MAX_IMAGE * 4 / 3 + 64
    && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(d.image);
}

export function chartPublishFrameUrl(bridge: string, dark: boolean, locale: string): string {
  const u = new URL("/chart-publish", CHART_PUBLISH_ORIGIN);
  u.searchParams.set("bridge", bridge);
  u.searchParams.set("theme", dark ? "dark" : "light");
  if (locale === "en" || locale === "cn") u.pathname = `/${locale === "cn" ? "zh" : "en"}/chart-publish`;
  return u.href;
}

/** Only a parent's known window and exact origin may send an image into the composer. */
export function trustedChartParent(origin: string, ownOrigin: string): boolean {
  return origin === ownOrigin || origin === "https://terminal.fomo.spot";
}

export function chartTickerAliases(ticker: string, dataTicker: string): string[] {
  return [...new Set([ticker, dataTicker].flatMap((s) => {
    const key = s.trim().toUpperCase();
    return [key, key.replace(/[12]!$/, ""), key.replace(/=F$/, "")];
  }).filter((s) => /^[A-Z0-9._/!^=-]{1,40}$/.test(s)))];
}

export function chartIdeaBody(input: {
  title: string; text: string; channelId: string; instrumentId: string;
  attachment: { url: string; name: string };
}) {
  const text = input.text.trim();
  return {
    title: input.title.trim(), preview: text.slice(0, 1000), content: text,
    isPaid: false, instrumentIds: input.instrumentId ? [input.instrumentId] : [],
    general: !input.instrumentId, attachments: [input.attachment],
    ...(input.channelId ? { channelId: input.channelId } : {}),
  };
}

/** Compatibility with the old chart composer only; never interprets user text as HTML.
 * Its exact paragraph encoding, matching plaintext preview and PNG attachment identify it.
 * Decode once, then pass plain text to the existing escaped renderer. No database rewrite.
 */
export function chartIdeaText(idea: { content: string; preview: string; attachments: unknown }): string {
  const { content, preview, attachments } = idea;
  if (!Array.isArray(attachments) || !attachments.some(a => a && typeof a.url === 'string' &&
      a.url.startsWith('/uploads/ideas/') && typeof a.name === 'string' && a.name.endsWith('.png')) ||
      !/^(?:<p>(?:[^<>]|<br>)*<\/p>)+$/.test(content)) return content;
  const encode = (text: string) => text.trim().split(/\n\s*\n/).map(p => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/\n/g, '<br>')}</p>`).join('');
  // For short posts the original preview also preserves runs of blank lines exactly.
  if (preview.length < 1000 && encode(preview) === content) return preview;
  const entities: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
  const decoded = [...content.matchAll(/<p>((?:[^<>]|<br>)*)<\/p>/g)].map(m =>
    m[1].replace(/<br>/g, '\n').replace(/&(?:amp|lt|gt|quot|#39);/g, entity => entities[entity])).join('\n\n');
  return decoded.slice(0, 1000) === preview && encode(decoded) === content ? decoded : content;
}
