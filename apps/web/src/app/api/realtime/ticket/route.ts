import { createTicket } from "@huddle/shared/ticket";
import { realtimeSecret } from "@/lib/realtime";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ error: "unauthorized" }, { status: 401 });

  const ticket = createTicket({ id: session.user.id, name: session.user.name }, realtimeSecret());
  const url = process.env.REALTIME_PUBLIC_URL ?? `ws://localhost:${process.env.REALTIME_PORT ?? 4001}/ws`;
  return Response.json({ ticket, url }, { headers: { "cache-control": "no-store" } });
}
