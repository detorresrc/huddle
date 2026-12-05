import { createHmac, timingSafeEqual } from "node:crypto";

/** Short-lived token the browser presents when opening the realtime WebSocket. */
export interface TicketPayload {
  uid: string;
  name: string;
  exp: number; // unix seconds
}

const TTL_SECONDS = 60;

function sign(body: string, secret: string) {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

export function createTicket(user: { id: string; name: string }, secret: string, now = Date.now()) {
  const payload: TicketPayload = { uid: user.id, name: user.name, exp: Math.floor(now / 1000) + TTL_SECONDS };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body, secret)}`;
}

export function verifyTicket(ticket: string, secret: string, now = Date.now()): TicketPayload | null {
  const [body, sig, extra] = ticket.split(".");
  if (!body || !sig || extra !== undefined) return null;
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as TicketPayload;
    if (typeof payload.uid !== "string" || typeof payload.exp !== "number") return null;
    if (payload.exp < Math.floor(now / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}
