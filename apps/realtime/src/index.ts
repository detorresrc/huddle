/**
 * Realtime gateway.
 *
 * - Browsers connect to /ws?ticket=<ticket>. Tickets are minted by the web app
 *   (/api/realtime/ticket) and signed with REALTIME_INTERNAL_SECRET.
 * - Clients subscribe to topics (`channel:<id>`, `user:<id>`, `presence:<teamId>`).
 *   Each subscription is authorized against the database.
 * - Presence: a user is online while at least one of their sockets is open. Changes are
 *   sent on `presence:<teamId>` for each of their teams; subscribing returns a snapshot.
 * - The web app publishes events through POST /publish (shared-secret auth)
 *   after it has written to Postgres.
 */
import { createServer, type IncomingMessage } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { and, eq } from "drizzle-orm";
import { canAccessChannel, createDb, teamMembers } from "@huddle/db";
import { presenceTopic, type ChannelEvent, type ClientMessage } from "@huddle/shared/events";
import { verifyTicket } from "@huddle/shared/ticket";

const PORT = Number(process.env.REALTIME_PORT ?? 4001);
const SECRET = process.env.REALTIME_INTERNAL_SECRET;
if (!SECRET) throw new Error("REALTIME_INTERNAL_SECRET is not set");

const MAX_BODY_BYTES = 256 * 1024;
const MAX_PUBLISH_TOPICS = 2000;
const MAX_SUBSCRIPTIONS_PER_SOCKET = 200;
/** Messages a browser may send per socket in 10 seconds (subscribe, typing); more are dropped. */
const MAX_CLIENT_MESSAGES = 60;
const CLIENT_WINDOW_MS = 10_000;
const TOPIC_RE = /^(channel|user|presence):[0-9a-zA-Z_-]{1,64}$/;
/** How long someone stays "online" after their last tab closes, so reloads don't flicker. */
const OFFLINE_GRACE_MS = Number(process.env.PRESENCE_GRACE_MS ?? 5000);

const db = createDb();

interface Client {
  userId: string;
  userName: string;
  topics: Set<string>;
  /** Start of the current rate window and messages received in it. */
  windowStart: number;
  received: number;
}

const clients = new WeakMap<WebSocket, Client>();
/** Open sockets per user, so access can be revoked from every tab at once. */
const socketsByUser = new Map<string, Set<WebSocket>>();
const topics = new Map<string, Set<WebSocket>>();

/* -------------------------------- presence -------------------------------- */

/** Online users and the teams their status is shown to. A user is a key here while online. */
const onlineTeams = new Map<string, Set<string>>();
const offlineTimers = new Map<string, ReturnType<typeof setTimeout>>();

function sendPresence(teamId: string, userId: string, online: boolean) {
  broadcast(presenceTopic(teamId), { type: "presence.changed", userId, online } satisfies ChannelEvent);
}

async function userTeamIds(userId: string) {
  const rows = await db.select({ teamId: teamMembers.teamId }).from(teamMembers).where(eq(teamMembers.userId, userId));
  return rows.map((r) => r.teamId);
}

async function isTeamMember(userId: string, teamId: string) {
  const [row] = await db
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)))
    .limit(1);
  return !!row;
}

/** Shows the user as online in a team (no-op if already shown there). */
function addOnlineTeam(userId: string, teamId: string) {
  const teams = onlineTeams.get(userId);
  if (!teams || teams.has(teamId)) return;
  teams.add(teamId);
  sendPresence(teamId, userId, true);
}

function markOnline(userId: string) {
  const pending = offlineTimers.get(userId);
  if (pending) {
    clearTimeout(pending);
    offlineTimers.delete(userId);
  }
  if (onlineTeams.has(userId)) return;
  onlineTeams.set(userId, new Set());
  userTeamIds(userId)
    .then((ids) => {
      for (const id of ids) addOnlineTeam(userId, id);
    })
    .catch((err) => console.error("presence lookup failed", err));
}

function markOfflineSoon(userId: string) {
  if (offlineTimers.has(userId)) return;
  offlineTimers.set(
    userId,
    setTimeout(() => {
      offlineTimers.delete(userId);
      if (socketsByUser.has(userId)) return; // came back
      const teams = onlineTeams.get(userId);
      onlineTeams.delete(userId);
      for (const teamId of teams ?? []) sendPresence(teamId, userId, false);
    }, OFFLINE_GRACE_MS),
  );
}

function onlineIn(teamId: string) {
  return [...onlineTeams].filter(([, teams]) => teams.has(teamId)).map(([userId]) => userId);
}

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
  if (kind === "presence") return isTeamMember(client.userId, id);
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
      // Left a team: stop showing their status there.
      for (const topic of revoked) {
        if (typeof topic !== "string" || !topic.startsWith("presence:")) continue;
        const teamId = topic.slice("presence:".length);
        if (onlineTeams.get(userId)?.delete(teamId)) sendPresence(teamId, userId, false);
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
    clients.set(ws, { userId: payload.uid, userName: payload.name, topics: new Set(), windowStart: Date.now(), received: 0 });
    let mine = socketsByUser.get(payload.uid);
    if (!mine) socketsByUser.set(payload.uid, (mine = new Set()));
    mine.add(ws);
    markOnline(payload.uid);
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", (ws) => {
  const client = clients.get(ws)!;

  ws.on("message", async (raw) => {
    const now = Date.now();
    if (now - client.windowStart >= CLIENT_WINDOW_MS) {
      client.windowStart = now;
      client.received = 0;
    }
    if (++client.received > MAX_CLIENT_MESSAGES) return;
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
        if (await canSubscribe(client, msg.topic)) {
          addToTopic(ws, msg.topic);
          if (msg.topic.startsWith("presence:")) {
            const teamId = msg.topic.slice("presence:".length);
            // Covers teams joined after this socket opened.
            addOnlineTeam(client.userId, teamId);
            const event: ChannelEvent = { type: "presence.snapshot", online: onlineIn(teamId) };
            ws.send(JSON.stringify({ topic: msg.topic, event }));
          }
        } else ws.send(JSON.stringify({ topic: msg.topic, error: "forbidden" }));
      } else if (msg.type === "unsubscribe") {
        removeFromTopic(ws, msg.topic);
      } else if (msg.type === "typing") {
        // Only relay typing for topics this socket is actually subscribed to.
        if (msg.topic.startsWith("channel:") && client.topics.has(msg.topic)) {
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
    if (mine?.size === 0) {
      socketsByUser.delete(client.userId);
      markOfflineSoon(client.userId);
    }
  });
});

server.listen(PORT, () => console.log(`realtime listening on :${PORT}`));
