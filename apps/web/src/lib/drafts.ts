/**
 * Unsent message drafts, kept in this browser's localStorage. Keys include the user id, so two
 * people sharing a browser don't see each other's drafts; signing out removes them all.
 */

const PREFIX = "huddle:draft:v1:";
/** Drafts older than this are dropped when read. */
const MAX_AGE_MS = 30 * 24 * 60 * 60_000;

export const draftKey = (userId: string, channelId: string, threadRootId?: string | null) =>
  `${PREFIX}${userId}:${channelId}${threadRootId ? `:${threadRootId}` : ""}`;

function storage() {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null; // blocked (private mode, site settings)
  }
}

export function readDraft(key: string): string {
  const raw = storage()?.getItem(key);
  if (!raw) return "";
  try {
    const { text, at } = JSON.parse(raw) as { text: string; at: number };
    if (typeof text !== "string" || Date.now() - at > MAX_AGE_MS) {
      storage()?.removeItem(key);
      return "";
    }
    return text;
  } catch {
    return "";
  }
}

export function writeDraft(key: string, text: string) {
  const s = storage();
  if (!s) return;
  try {
    if (text.trim()) s.setItem(key, JSON.stringify({ text, at: Date.now() }));
    else s.removeItem(key);
  } catch {
    /* storage full: the draft just isn't kept */
  }
}

/** Removes every draft in this browser (on sign-out). */
export function clearAllDrafts() {
  const s = storage();
  if (!s) return;
  for (let i = s.length - 1; i >= 0; i--) {
    const k = s.key(i);
    if (k?.startsWith(PREFIX)) s.removeItem(k);
  }
}
