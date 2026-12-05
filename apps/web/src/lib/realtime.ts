import "server-only";
import type { ChannelEvent } from "@huddle/shared/events";

const INTERNAL_URL = process.env.REALTIME_INTERNAL_URL ?? `http://localhost:${process.env.REALTIME_PORT ?? 4001}`;

export function realtimeSecret() {
  const secret = process.env.REALTIME_INTERNAL_SECRET;
  if (!secret) throw new Error("REALTIME_INTERNAL_SECRET is not set");
  return secret;
}

/**
 * Pushes an event to subscribers. Failures are logged, not thrown: the data is
 * already stored, and clients refetch when they reconnect.
 */
export async function publish(topic: string | string[], event: ChannelEvent) {
  try {
    const res = await fetch(`${INTERNAL_URL}/publish`, {
      method: "POST",
      headers: { authorization: `Bearer ${realtimeSecret()}`, "content-type": "application/json" },
      body: JSON.stringify(Array.isArray(topic) ? { topics: topic, event } : { topic, event }),
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) console.error("realtime publish failed", res.status);
  } catch (err) {
    console.error("realtime publish error", err);
  }
}
