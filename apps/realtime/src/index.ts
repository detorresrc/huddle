/**
 * Realtime gateway. Clients connect over WebSocket and subscribe to topics
 * such as `channel:<id>` and `user:<id>`. The web app publishes events here
 * through the internal HTTP endpoint after it writes to Postgres.
 *
 * Auth and authorization are added in the next step; for now the server only
 * proves the pub/sub path works.
 */
import { createServer } from "node:http";
import { WebSocket, WebSocketServer } from "ws";

const PORT = Number(process.env.REALTIME_PORT ?? 4001);
const INTERNAL_SECRET = process.env.REALTIME_INTERNAL_SECRET;
const MAX_BODY_BYTES = 64 * 1024;

type ClientMsg = { type: "subscribe" | "unsubscribe"; topic: string };

const topics = new Map<string, Set<WebSocket>>();
const socketTopics = new WeakMap<WebSocket, Set<string>>();

function subscribe(ws: WebSocket, topic: string) {
  let subs = topics.get(topic);
  if (!subs) topics.set(topic, (subs = new Set()));
  subs.add(ws);
  let mine = socketTopics.get(ws);
  if (!mine) socketTopics.set(ws, (mine = new Set()));
  mine.add(topic);
}

function unsubscribe(ws: WebSocket, topic: string) {
  const subs = topics.get(topic);
  subs?.delete(ws);
  if (subs?.size === 0) topics.delete(topic);
  socketTopics.get(ws)?.delete(topic);
}

function publish(topic: string, event: unknown) {
  const payload = JSON.stringify({ topic, event });
  for (const ws of topics.get(topic) ?? []) {
    if (ws.readyState === WebSocket.OPEN) ws.send(payload);
  }
}

function readBody(req: import("node:http").IncomingMessage): Promise<string> {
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

  if (url.pathname === "/publish" && req.method === "POST") {
    if (!INTERNAL_SECRET || req.headers.authorization !== `Bearer ${INTERNAL_SECRET}`) {
      res.writeHead(401).end("Unauthorized");
      return;
    }
    try {
      const { topic, event } = JSON.parse(await readBody(req)) as { topic?: string; event?: unknown };
      if (!topic || event === undefined) {
        res.writeHead(400).end("Bad request");
        return;
      }
      publish(topic, event);
      res.writeHead(204).end();
    } catch {
      res.writeHead(400).end("Bad request");
    }
    return;
  }

  res.writeHead(404).end("Not found");
});

const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname !== "/ws") {
    socket.destroy();
    return;
  }
  // TODO(auth): validate the session cookie before upgrading.
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
});

wss.on("connection", (ws) => {
  ws.on("message", (raw) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (typeof msg.topic !== "string") return;
    // TODO(auth): check the user may access this topic.
    if (msg.type === "subscribe") subscribe(ws, msg.topic);
    else if (msg.type === "unsubscribe") unsubscribe(ws, msg.topic);
  });
  ws.on("close", () => {
    for (const topic of socketTopics.get(ws) ?? []) unsubscribe(ws, topic);
  });
});

server.listen(PORT, () => console.log(`realtime listening on :${PORT}`));
