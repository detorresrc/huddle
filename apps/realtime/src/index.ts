/**
 * Realtime gateway.
 *
 * - Browsers connect to /ws?ticket=<ticket>. Tickets are minted by the web app
 *   (/api/realtime/ticket) and signed with REALTIME_INTERNAL_SECRET.
 * - Clients subscribe to topics (`channel:<id>`, `user:<id>`, `presence:<teamId>`).
 *   Each subscription is authorized against the database.
 * - Presence: a user is online while at least one of their sockets is open, and idle when
 *   every one of their tabs says it has had no activity for a while. Changes are sent on
 *   `presence:<teamId>` for each of their teams; subscribing returns a snapshot. People who
 *   chose "Appear offline" are left out, so their real state never reaches other browsers.
 * - The web app publishes events through POST /publish (shared-secret auth)
 *   after it has written to Postgres.
 */
import { createServer, type IncomingMessage } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { and, eq } from "drizzle-orm";
import { canAccessChannel, createDb, teamMembers, userPreferences } from "@huddle/db";
import { presenceTopic, type ChannelEvent, type ClientMessage, type PersonStatus } from "@huddle/shared/events";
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
  /** This tab reported no activity for a while. */
  idle: boolean;
}

const clients = new WeakMap<WebSocket, Client>();
/** Open sockets per user, so access can be revoked from every tab at once. */
const socketsByUser = new Map<string, Set<WebSocket>>();
const topics = new Map<string, Set<WebSocket>>();

/* -------------------------------- presence -------------------------------- */

/** Online users and the teams their status is shown to. A user is a key here while online. */
const onlineTeams = new Map<string, Set<string>>();
const offlineTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Online users all of whose tabs are idle. */
const idleUsers = new Set<string>();
/** "Appear offline": until when (ms), or null until changed. Loaded when someone comes online. */
const hidden = new Map<string, number | null>();
const hiddenTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Settles once a user's teams and "Appear offline" choice are loaded, so nothing leaks before. */
const presenceReady = new Map<string, Promise<void>>();

/** Shown as online to teammates: connected, and not appearing offline. */
const visible = (userId: string) => onlineTeams.has(userId) && !hidden.has(userId);

function sendPresence(teamId: string, userId: string, online: boolean) {
  const event: ChannelEvent = online
    ? { type: "presence.changed", userId, online, idle: idleUsers.has(userId) }
    : { type: "presence.changed", userId, online };
  broadcast(presenceTopic(teamId), event);
}

/** Tells all of someone's teams that they came online or went offline (as others see it). */
function announce(userId: string, online: boolean) {
  for (const teamId of onlineTeams.get(userId) ?? []) sendPresence(teamId, userId, online);
}

/** Starts or stops "Appear offline", announcing the change when they're connected. */
function setHidden(userId: string, until: number | null | false) {
  const before = visible(userId);
  clearTimeout(hiddenTimers.get(userId));
  hiddenTimers.delete(userId);
  if (until === false || (until !== null && until <= Date.now())) hidden.delete(userId);
  else {
    hidden.set(userId, until);
    if (until !== null) hiddenTimers.set(userId, setTimeout(() => setHidden(userId, false), Math.min(until - Date.now(), 2 ** 31 - 1)));
  }
  const after = visible(userId);
  if (before !== after) announce(userId, after);
}

async function loadHidden(userId: string) {
  const [row] = await db
    .select({ availability: userPreferences.availability, until: userPreferences.availabilityUntil })
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);
  if (row?.availability === "offline") setHidden(userId, row.until ? row.until.getTime() : null);
}

/** Re-checks whether all of someone's tabs are idle, and announces a change. */
function updateIdle(userId: string) {
  const sockets = socketsByUser.get(userId);
  const idle = !!sockets?.size && [...sockets].every((ws) => clients.get(ws)?.idle);
  if (idle === idleUsers.has(userId)) return;
  if (idle) idleUsers.add(userId);
  else idleUsers.delete(userId);
  if (visible(userId)) announce(userId, true);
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
  if (!hidden.has(userId)) sendPresence(teamId, userId, true);
}

function markOnline(userId: string) {
  const pending = offlineTimers.get(userId);
  if (pending) {
    clearTimeout(pending);
    offlineTimers.delete(userId);
  }
  if (onlineTeams.has(userId)) return;
  onlineTeams.set(userId, new Set());
  presenceReady.set(
    userId,
    Promise.all([userTeamIds(userId), loadHidden(userId)])
      .then(([ids]) => {
        for (const id of ids) addOnlineTeam(userId, id);
      })
      .catch((err) => console.error("presence lookup failed", err)),
  );
}

function markOfflineSoon(userId: string) {
  if (offlineTimers.has(userId)) return;
  offlineTimers.set(
    userId,
    setTimeout(() => {
      offlineTimers.delete(userId);
      if (socketsByUser.has(userId)) return; // came back
      const wasVisible = visible(userId);
      const teams = onlineTeams.get(userId);
      onlineTeams.delete(userId);
      idleUsers.delete(userId);
      presenceReady.delete(userId);
      // Loaded again from the database when they come back.
      clearTimeout(hiddenTimers.get(userId));
      hiddenTimers.delete(userId);
      hidden.delete(userId);
      if (wasVisible) for (const teamId of teams ?? []) sendPresence(teamId, userId, false);
    }, OFFLINE_GRACE_MS),
  );
}

function onlineIn(teamId: string) {
  return [...onlineTeams].filter(([userId, teams]) => teams.has(teamId) && visible(userId)).map(([userId]) => userId);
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
        const shown = visible(userId);
        if (onlineTeams.get(userId)?.delete(teamId) && shown) sendPresence(teamId, userId, false);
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
      // A status change may start or stop "Appear offline".
      const e = event as { type?: string; userId?: unknown; status?: PersonStatus };
      if (e?.type === "status.changed" && typeof e.userId === "string" && e.status) {
        const until = e.status.availabilityUntil ? Date.parse(e.status.availabilityUntil) : null;
        setHidden(e.userId, e.status.availability === "offline" && !Number.isNaN(until) ? until : false);
      }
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
    clients.set(ws, { userId: payload.uid, userName: payload.name, topics: new Set(), windowStart: Date.now(), received: 0, idle: false });
    let mine = socketsByUser.get(payload.uid);
    if (!mine) socketsByUser.set(payload.uid, (mine = new Set()));
    mine.add(ws);
    markOnline(payload.uid);
    updateIdle(payload.uid); // a new tab counts as activity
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
    if (msg?.type === "idle") {
      client.idle = msg.idle === true;
      updateIdle(client.userId);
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
            // Wait until we know whether they appear offline, then cover teams joined after this socket opened.
            await presenceReady.get(client.userId);
            addOnlineTeam(client.userId, teamId);
            const online = onlineIn(teamId);
            const event: ChannelEvent = { type: "presence.snapshot", online, idle: online.filter((id) => idleUsers.has(id)) };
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
    } else updateIdle(client.userId); // the tabs left may all be idle
  });
});

server.listen(PORT, () => console.log(`realtime listening on :${PORT}`));
