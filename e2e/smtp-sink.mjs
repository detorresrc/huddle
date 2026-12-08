// A tiny SMTP server for the browser tests: accepts every message and keeps it in memory.
// GET http://127.0.0.1:<HTTP_PORT>/ returns the messages as JSON ({ to, subject, body }).
// Plain SMTP only (no TLS, no auth), bound to localhost. Not for real mail.
import http from "node:http";
import net from "node:net";

const SMTP_PORT = Number(process.env.SINK_SMTP_PORT ?? 2599);
const HTTP_PORT = Number(process.env.SINK_HTTP_PORT ?? 2598);
const mails = [];

/** Undoes quoted-printable encoding (soft line breaks and =XX bytes). */
function decodeQuotedPrintable(s) {
  const bytes = s.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return Buffer.from(bytes, "latin1").toString("utf8");
}

function parse(raw) {
  const [head, ...rest] = raw.split(/\r?\n\r?\n/);
  const header = (name) => head.match(new RegExp(`^${name}:\\s*(.*(?:\\r?\\n[ \\t].*)*)`, "im"))?.[1].replace(/\r?\n[ \t]/g, " ").trim() ?? "";
  return { to: header("To"), subject: header("Subject"), body: decodeQuotedPrintable(rest.join("\n\n")) };
}

net
  .createServer((socket) => {
    let buffer = "";
    let inData = false;
    const reply = (line) => socket.write(`${line}\r\n`);
    reply("220 e2e-sink ready");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("latin1");
      for (;;) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end === -1) return;
          mails.push(parse(buffer.slice(0, end).replace(/^\.\./gm, ".")));
          buffer = buffer.slice(end + 5);
          inData = false;
          reply("250 OK");
          continue;
        }
        const nl = buffer.indexOf("\r\n");
        if (nl === -1) return;
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO" || cmd === "HELO") reply("250 e2e-sink");
        else if (cmd === "DATA") {
          inData = true;
          reply("354 End with <CRLF>.<CRLF>");
        } else if (cmd === "QUIT") {
          reply("221 Bye");
          socket.end();
          return;
        } else reply("250 OK");
      }
    });
    socket.on("error", () => {});
  })
  .listen(SMTP_PORT, "127.0.0.1");

http
  .createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(mails));
  })
  .listen(HTTP_PORT, "127.0.0.1", () => console.log(`smtp sink on ${SMTP_PORT}, mails at http://127.0.0.1:${HTTP_PORT}/`));
