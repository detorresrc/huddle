/** Pure helpers for message search, kept free of database imports so they can be unit tested. */

export const MAX_QUERY_LENGTH = 200;
const MAX_TERMS = 8;

/** The words of a search box entry: letters and digits only, lowercased, at most 8. */
export function searchTerms(q: string): string[] {
  const words = q.slice(0, MAX_QUERY_LENGTH).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words)].slice(0, MAX_TERMS);
}

/**
 * A Postgres `to_tsquery('simple', …)` expression matching messages that contain every word,
 * each as a prefix (so "deplo" finds "deploy"). Only letters and digits reach the query,
 * so user input can't produce tsquery syntax errors. Returns null when there is nothing to search.
 */
export function toTsQuery(q: string): string | null {
  const terms = searchTerms(q);
  return terms.length ? terms.map((t) => `${t}:*`).join(" & ") : null;
}

/** Escapes `%`, `_` and `\` for a LIKE pattern. */
export function escapeLike(s: string) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Splits text into pieces, marking the ones that start one of the search words,
 * so the results page can highlight them.
 */
export function highlightParts(text: string, terms: string[]): { text: string; hit: boolean }[] {
  if (terms.length === 0) return [{ text, hit: false }];
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${escaped.join("|")})[\\p{L}\\p{N}]*`, "giu");
  const parts: { text: string; hit: boolean }[] = [];
  let pos = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > pos) parts.push({ text: text.slice(pos, m.index), hit: false });
    parts.push({ text: m[0], hit: true });
    pos = m.index + m[0].length;
  }
  if (pos < text.length) parts.push({ text: text.slice(pos), hit: false });
  return parts;
}

/** About `size` characters of text around the first highlighted word. */
export function snippet(text: string, terms: string[], size = 220): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= size) return flat;
  const first = highlightParts(flat, terms).findIndex((p) => p.hit);
  const offset = first <= 0 ? 0 : highlightParts(flat, terms).slice(0, first).reduce((n, p) => n + p.text.length, 0);
  const start = Math.max(0, Math.min(offset - 60, flat.length - size));
  return `${start > 0 ? "…" : ""}${flat.slice(start, start + size).trim()}${start + size < flat.length ? "…" : ""}`;
}
