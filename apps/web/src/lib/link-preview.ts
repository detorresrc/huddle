import "server-only";
import { lookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { eq, sql } from "drizzle-orm";
import { linkPreviews } from "@huddle/db";
import { db } from "./db";
import { isPrivateAddress, parsePreview, previewableUrl } from "./link-preview-parse";

const TIMEOUT_MS = 5000;
const MAX_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;
/** A preview is fetched again after this long; failures are retried sooner. */
const FRESH_DAYS = 7;
const RETRY_FAILED_HOURS = 6;

/**
 * DNS lookup that refuses private and internal addresses, so a pasted link can't make the
 * server reach its own network (other containers, the cloud metadata service). It runs at
 * connect time, so a name can't pass the check and then point somewhere else.
 */
const safeLookup: typeof lookup = ((hostname: string, options: unknown, callback: unknown) => {
  const cb = (typeof options === "function" ? options : callback) as (err: Error | null, address?: unknown, family?: number) => void;
  const opts = (typeof options === "object" && options ? options : {}) as { all?: boolean };
  lookup(hostname, { all: true }, (err, addresses) => {
    if (err) return cb(err);
    const list = addresses as { address: string; family: number }[];
    if (list.length === 0 || list.some((a) => isPrivateAddress(a.address))) return cb(new Error("blocked address"));
    if (opts.all) cb(null, list);
    else cb(null, list[0].address, list[0].family);
  });
}) as typeof lookup;

/** GETs a page as text, following a few redirects, each one checked again. */
function fetchPage(url: URL, redirects = 0): Promise<{ url: URL; html: string } | null> {
  if (isIP(url.hostname.replace(/^\[|\]$/g, "")) && isPrivateAddress(url.hostname.replace(/^\[|\]$/g, ""))) return Promise.resolve(null);
  return new Promise((resolve) => {
    const client = url.protocol === "https:" ? https : http;
    const req = client.get(
      url,
      {
        lookup: safeLookup,
        timeout: TIMEOUT_MS,
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; HuddleLinkPreview/1.0)",
          accept: "text/html,application/xhtml+xml",
          "accept-language": "en",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location && redirects < MAX_REDIRECTS) {
          res.resume();
          let next: URL;
          try {
            next = new URL(res.headers.location, url);
          } catch {
            return resolve(null);
          }
          if (!previewableUrl(next.href)) return resolve(null);
          return resolve(fetchPage(next, redirects + 1));
        }
        const type = String(res.headers["content-type"] ?? "");
        if (status !== 200 || !/text\/html|application\/xhtml/i.test(type)) {
          res.resume();
          return resolve(null);
        }
        let size = 0;
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => {
          size += c.length;
          chunks.push(c);
          // The <head> is near the top; there's no need for the rest.
          if (size >= MAX_BYTES) res.destroy();
        });
        const done = () => resolve({ url, html: Buffer.concat(chunks).toString("utf8") });
        res.on("end", done);
        res.on("close", done);
        res.on("error", () => resolve(null));
      },
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(null));
  });
}

/**
 * The stored preview for a link, fetching (or refreshing) it when needed. Returns whether a
 * usable preview now exists.
 */
export async function ensureLinkPreview(rawUrl: string): Promise<boolean> {
  const url = previewableUrl(rawUrl);
  if (!url) return false;
  const [cached] = await db.select().from(linkPreviews).where(eq(linkPreviews.url, url)).limit(1);
  const ageMs = cached ? Date.now() - cached.fetchedAt.getTime() : Infinity;
  if (cached && ageMs < (cached.ok ? FRESH_DAYS * 86_400_000 : RETRY_FAILED_HOURS * 3_600_000)) return cached.ok;

  const page = await fetchPage(new URL(url)).catch(() => null);
  const parsed = page ? parsePreview(page.html, page.url) : null;
  const row = {
    url,
    ok: !!parsed,
    title: parsed?.title ?? null,
    description: parsed?.description ?? null,
    imageUrl: parsed?.imageUrl ?? null,
    siteName: parsed?.siteName ?? null,
  };
  await db
    .insert(linkPreviews)
    .values(row)
    .onConflictDoUpdate({ target: linkPreviews.url, set: { ...row, fetchedAt: sql`now()` } });
  return row.ok;
}
