/**
 * Realtime gateway.
 *
 * - Browsers connect to /ws?ticket=<ticket>. Tickets are minted by the web app
 *   (/api/realtime/ticket) and signed with REALTIME_INTERNAL_SECRET.
 * - Clients subscribe to topics (`channel:<id>`, `user:<id>`). Each subscription
 *   is authorized against the database.
 * - The web app publishes events through POST /publish (shared-secret auth)
 *   after it has written to Postgres.
 */
import { createServer, type IncomingMessage } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { canAccessChannel, createDb } from "@huddle/db";
import type { ClientMessage } from "@huddle/shared/events";
import { verifyTicket } from "@huddle/shared/ticket";

const PORT = Number(process.env.REALTIME_PORT ?? 4001);
const SECRET = process.env.REALTIME_INTERNAL_SECRET;
if (!SECRET) throw new Error("REALTIME_INTERNAL_SECRET is not set");

const MAX_BODY_BYTES = 256 * 1024;
const MAX_PUBLISH_TOPICS = 2000;
const MAX_SUBSCRIPTIONS_PER_SOCKET = 200;
const TOPIC_RE = /^(channel|user):[0-9a-zA-Z_-]{1,64}$/;

const db = createDb();

interface Client {
  userId: string;
  userName: string;
  topics: Set<string>;
}

const clients = new WeakMap<WebSocket, Client>();
/** Open sockets per user, so access can be revoked from every tab at once. */
const socketsByUser = new Map<string, Set<WebSocket>>();
const topics = new Map<string, Set<WebSocket>>();

function addToTopic(ws: WebSocket, topic: string) {
  let subs = topics.get(topic);
  if (!subs) topics.set(topic, (subs = new Set()));
  subs.add(ws);
  clients.get(ws)?.topics.add(topic);
}

function removeFromTopic(ws: WebSocket, topic: string) {
  const subs = topics.get(topic);
  subs?.delete(ws);
  if (subs?.size === 0) topics.delete(topic);
  clients.get(ws)?.topics.delete(topic);
}

function broadcast(topic: string, event: unknown, except?: WebSocket) {
  const payload = JSON.stringify({ topic, event });
  for (const ws of topics.get(topic) ?? []) {
    if (ws !== except && ws.readyState === WebSocket.OPEN) ws.send(payload);
  }
}

async function canSubscribe(client: Client, topic: string) {
  const [kind, id] = topic.split(":");
  if (kind === "user") return id === client.userId;
  if (kind === "channel") return canAccessChannel(db, client.userId, id);
  return false;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");

  if (url.pathname === "/health") {
    res.writeHead(200).end("ok");
    return;
  }

  if (url.pathname === "/revoke" && req.method === "POST") {
    // Called when someone leaves or is removed from a channel or team: drop their live subscriptions now.
    if (req.headers.authorization !== `Bearer ${SECRET}`) {
      res.writeHead(401).end("Unauthorized");
      return;
    }
    try {
      const { userId, topics: revoked } = JSON.parse(await readBody(req)) as { userId?: string; topics?: string[] };
      if (typeof userId !== "string" || !Array.isArray(revoked)) {
        res.writeHead(400).end("Bad request");
        return;
      }
      for (const ws of socketsByUser.get(userId) ?? []) {
        for (const topic of revoked) if (typeof topic === "string") removeFromTopic(ws, topic);
      }
      res.writeHead(204).end();
    } catch {
      res.writeHead(400).end("Bad request");
    }
    return;
  }

  if (url.pathname === "/publish" && req.method === "POST") {
    if (req.headers.authorization !== `Bearer ${SECRET}`) {
      res.writeHead(401).end("Unauthorized");
      return;
    }
    try {
      const { topic, topics, event } = JSON.parse(await readBody(req)) as {
        topic?: string;
        topics?: string[];
        event?: unknown;
      };
      const targets = topics ?? (topic ? [topic] : []);
      if (targets.length === 0 || targets.length > MAX_PUBLISH_TOPICS || event === undefined) {
        res.writeHead(400).end("Bad request");
        return;
      }
      for (const t of targets) if (typeof t === "string") broadcast(t, event);
      res.writeHead(204).end();
    } catch {
      res.writeHead(400).end("Bad request");
    }
    return;
  }

  res.writeHead(404).end("Not found");
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const payload = url.pathname === "/ws" ? verifyTicket(url.searchParams.get("ticket") ?? "", SECRET) : null;
  if (!payload) {
    socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    clients.set(ws, { userId: payload.uid, userName: payload.name, topics: new Set() });
    let mine = socketsByUser.get(payload.uid);
    if (!mine) socketsByUser.set(payload.uid, (mine = new Set()));
    mine.add(ws);
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", (ws) => {
  const client = clients.get(ws)!;

  ws.on("message", async (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (typeof msg?.topic !== "string" || !TOPIC_RE.test(msg.topic)) return;

    try {
      if (msg.type === "subscribe") {
        if (client.topics.size >= MAX_SUBSCRIPTIONS_PER_SOCKET) return;
        if (await canSubscribe(client, msg.topic)) addToTopic(ws, msg.topic);
        else ws.send(JSON.stringify({ topic: msg.topic, error: "forbidden" }));
      } else if (msg.type === "unsubscribe") {
        removeFromTopic(ws, msg.topic);
      } else if (msg.type === "typing") {
        // Only relay typing for topics this socket is actually subscribed to.
        if (client.topics.has(msg.topic)) {
          broadcast(
            msg.topic,
            { type: "typing", userId: client.userId, userName: client.userName, threadRootId: msg.threadRootId ?? null },
            ws,
          );
        }
      }
    } catch (err) {
      console.error("ws message error", err);
    }
  });

  ws.on("close", () => {
    for (const topic of [...client.topics]) removeFromTopic(ws, topic);
    const mine = socketsByUser.get(client.userId);
    mine?.delete(ws);
    if (mine?.size === 0) socketsByUser.delete(client.userId);
  });
});

server.listen(PORT, () => console.log(`realtime listening on :${PORT}`));
