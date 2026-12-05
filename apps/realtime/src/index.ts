/**
 * Realtime gateway. Clients connect over WebSocket and subscribe to topics
 * such as `channel:<id>` and `user:<id>`. The web app publishes events here
 * through the internal HTTP endpoint after it writes to Postgres.
 *
 * Auth and authorization are added in the next step; for now the server only
 * proves the pub/sub path works.
 */
const PORT = Number(process.env.REALTIME_PORT ?? 4001);
const INTERNAL_SECRET = process.env.REALTIME_INTERNAL_SECRET;

type ClientMsg = { type: "subscribe" | "unsubscribe"; topic: string };

const server = Bun.serve({
  port: PORT,
  async fetch(req, server) {
    const url = new URL(req.url);

    if (url.pathname === "/health") return new Response("ok");

    if (url.pathname === "/ws") {
      // TODO(auth): validate the session cookie before upgrading.
      return server.upgrade(req) ? undefined : new Response("Upgrade failed", { status: 400 });
    }

    if (url.pathname === "/publish" && req.method === "POST") {
      if (!INTERNAL_SECRET || req.headers.get("authorization") !== `Bearer ${INTERNAL_SECRET}`) {
        return new Response("Unauthorized", { status: 401 });
      }
      const { topic, event } = (await req.json()) as { topic?: string; event?: unknown };
      if (!topic || event === undefined) return new Response("Bad request", { status: 400 });
      server.publish(topic, JSON.stringify({ topic, event }));
      return new Response(null, { status: 204 });
    }

    return new Response("Not found", { status: 404 });
  },
  websocket: {
    message(ws, raw) {
      let msg: ClientMsg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (typeof msg.topic !== "string") return;
      // TODO(auth): check the user may access this topic.
      if (msg.type === "subscribe") ws.subscribe(msg.topic);
      else if (msg.type === "unsubscribe") ws.unsubscribe(msg.topic);
    },
  },
});

console.log(`realtime listening on :${server.port}`);
