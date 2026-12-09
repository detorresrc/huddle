/** Pure helpers for link previews (no network or database), so they can be unit tested. */
import { isIP } from "node:net";

const LINK_RE = /https?:\/\/[^\s<>()]+/i;

/** The first http(s) link in a message, without trailing punctuation. */
export function firstLink(body: string): string | null {
  // Code spans and blocks are skipped: links there are examples, not things to preview.
  const text = body.replace(/```[\s\S]*?```/g, " ").replace(/`[^`\n]*`/g, " ");
  const m = LINK_RE.exec(text);
  if (!m) return null;
  return m[0].replace(/[.,;:!?'"]+$/, "");
}

/** A normalised URL worth fetching, or null (other schemes, odd ports, credentials, plain IPs). */
export function previewableUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "80" && u.port !== "443") return null;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return null;
  if (!host.includes(".") || /\.(local|localhost|internal|lan|home|corp)$/i.test(host)) return null;
  u.hash = "";
  return u.href;
}

/** Private, loopback, link-local, carrier-grade NAT, multicast and other non-public addresses. */
export function isPrivateAddress(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (kind === 6) {
    const v = address.toLowerCase();
    if (v === "::" || v === "::1") return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (mapped) return isPrivateAddress(mapped[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v) || v.startsWith("64:ff9b:") || v.startsWith("2001:db8");
  }
  return true;
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/\s+/g, " ")
    .trim();

const clip = (s: string | null, n: number) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Title, description, image and site name from a page's Open Graph tags, or its <title>. */
export function parsePreview(html: string, pageUrl: URL) {
  const head = html.slice(0, 200_000);
  const meta = new Map<string, string>();
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const key = /\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    const content = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (key && content !== undefined && !meta.has(key)) meta.set(key, decode(content));
  }
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1];
  const title = meta.get("og:title") || meta.get("twitter:title") || (titleTag ? decode(titleTag) : "");
  if (!title) return null;

  let imageUrl: string | null = null;
  const rawImage = meta.get("og:image") || meta.get("og:image:url") || meta.get("twitter:image");
  if (rawImage) {
    try {
      const img = new URL(rawImage, pageUrl);
      // Only https images: the page would refuse to load http ones anyway.
      if (img.protocol === "https:") imageUrl = img.href;
    } catch {
      /* ignore */
    }
  }
  return {
    title: clip(title, 200)!,
    description: clip(meta.get("og:description") || meta.get("twitter:description") || meta.get("description") || null, 300),
    imageUrl,
    siteName: clip(meta.get("og:site_name") || pageUrl.hostname.replace(/^www\./, ""), 80),
  };
}
