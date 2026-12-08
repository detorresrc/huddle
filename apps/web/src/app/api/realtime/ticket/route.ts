import { createTicket } from "@huddle/shared/ticket";
import { realtimeSecret } from "@/lib/realtime";
import { hit } from "@/lib/rate-limit";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ error: "unauthorized" }, { status: 401 });
  const allowed = hit("realtime", session.user.id);
  if (!allowed.ok) {
    return Response.json({ error: "too many connections" }, { status: 429, headers: { "retry-after": String(Math.ceil(allowed.retryAfterMs / 1000)) } });
  }

  const ticket = createTicket({ id: session.user.id, name: session.user.name }, realtimeSecret());
  const url = process.env.REALTIME_PUBLIC_URL ?? `ws://localhost:${process.env.REALTIME_PORT ?? 4001}/ws`;
  return Response.json({ ticket, url }, { headers: { "cache-control": "no-store" } });
}
