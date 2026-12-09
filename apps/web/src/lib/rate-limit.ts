/**
 * Per-person limits on actions people could use to flood the server (posting, uploading,
 * inviting). Counts are kept in this process's memory: the app runs as one web container.
 * Sign-in, sign-up and password resets are limited by Better Auth itself.
 */

export type Limit = { max: number; windowMs: number };

/** Defaults are well above what a person does by hand. */
export const LIMITS = {
  message: { max: 20, windowMs: 10_000 }, // posting
  edit: { max: 30, windowMs: 60_000 }, // edit, delete
  reaction: { max: 60, windowMs: 60_000 }, // reactions, pins, saves
  upload: { max: 40, windowMs: 10 * 60_000 },
  invite: { max: 50, windowMs: 60 * 60_000 }, // email invitations (per address sent)
  create: { max: 10, windowMs: 60 * 60_000 }, // teams and channels
  search: { max: 30, windowMs: 60_000 },
  realtime: { max: 30, windowMs: 60_000 }, // WebSocket tickets (reconnect loops)
  buzz: { max: 1, windowMs: 30_000 }, // per person per conversation (key includes the channel)
} satisfies Record<string, Limit>;

export type LimitName = keyof typeof LIMITS;

type Store = Map<string, number[]>;
const store: Store = ((globalThis as { __huddleRate?: Store }).__huddleRate ??= new Map());

/** RATE_LIMIT_SCALE=10 allows ten times as much (used by the browser tests); 0 turns limits off. */
function scale() {
  const n = Number(process.env.RATE_LIMIT_SCALE ?? 1);
  return Number.isFinite(n) && n >= 0 ? n : 1;
}

/**
 * Records one use (or `cost` uses) of `name` by `who`. Returns how long to wait when over the
 * limit; a refused attempt isn't counted.
 */
export function hit(
  name: LimitName,
  who: string,
  { cost = 1, now = Date.now(), limits = {} }: { cost?: number; now?: number; limits?: Partial<Record<LimitName, Limit>> } = {},
): { ok: true } | { ok: false; retryAfterMs: number } {
  const s = scale();
  if (s === 0) return { ok: true };
  const { max, windowMs } = limits[name] ?? LIMITS[name];
  const allowed = Math.max(1, Math.floor(max * s));
  const key = `${name}:${who}`;
  const recent = (store.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length + cost > allowed) {
    store.set(key, recent);
    const oldest = recent[Math.max(0, recent.length + cost - allowed - 1)] ?? now;
    return { ok: false, retryAfterMs: Math.max(1000, windowMs - (now - oldest)) };
  }
  for (let i = 0; i < cost; i++) recent.push(now);
  store.set(key, recent);
  if (store.size > 50_000) prune(now);
  return { ok: true };
}

function prune(now: number) {
  const longest = Math.max(...Object.values(LIMITS).map((l) => l.windowMs));
  for (const [k, times] of store) if (!times.some((t) => now - t < longest)) store.delete(k);
}

export function waitText(ms: number) {
  const s = Math.ceil(ms / 1000);
  if (s < 60) return `${s} second${s === 1 ? "" : "s"}`;
  const m = Math.ceil(s / 60);
  return `${m} minute${m === 1 ? "" : "s"}`;
}

/** The user-facing message for a refused action. */
export function tooFast(what: string, retryAfterMs: number) {
  return `You're ${what} too quickly. Try again in ${waitText(retryAfterMs)}.`;
}

/** For tests. */
export function resetRateLimits() {
  store.clear();
}
