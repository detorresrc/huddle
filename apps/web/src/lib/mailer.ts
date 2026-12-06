import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

/**
 * Outgoing email over SMTP. Configure with:
 *   SMTP_HOST, SMTP_PORT (default 587), SMTP_SECURE ("true" for port 465 / implicit TLS),
 *   SMTP_USER, SMTP_PASS, MAIL_FROM (e.g. "Huddle <no-reply@example.com>").
 * Without SMTP_HOST, development prints emails to the server log and production logs an error.
 */

export interface Mail {
  to: string | string[];
  subject: string;
  text: string;
  html: string;
  attachments?: { filename: string; content: string; contentType: string }[];
}

let transporter: Transporter | undefined;

function getTransporter() {
  if (!process.env.SMTP_HOST) return undefined;
  transporter ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
  });
  return transporter;
}

export const emailConfigured = () => !!process.env.SMTP_HOST;

const from = () => process.env.MAIL_FROM ?? `Huddle <no-reply@${appHost()}>`;

/** The public origin of the app, used to build links in emails. */
export function appUrl() {
  return (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

function appHost() {
  try {
    return new URL(appUrl()).hostname;
  } catch {
    return "localhost";
  }
}

/** Sends one email. Returns false instead of throwing, so a mail outage never breaks the action that triggered it. */
export async function sendMail(mail: Mail): Promise<boolean> {
  const t = getTransporter();
  if (!t) {
    if (process.env.NODE_ENV === "production") {
      console.error(`email not sent (SMTP_HOST is not set): "${mail.subject}"`);
    } else {
      console.log(`\n--- email (SMTP not configured) ---\nTo: ${[mail.to].flat().join(", ")}\nSubject: ${mail.subject}\n\n${mail.text}\n---\n`);
    }
    return false;
  }
  try {
    await t.sendMail({ from: from(), ...mail });
    return true;
  } catch (err) {
    console.error("email send failed", mail.subject, err);
    return false;
  }
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A plain, single-button email in both text and HTML forms. All values are escaped. */
export function simpleEmail(args: { heading: string; lines: string[]; buttonLabel: string; buttonUrl: string; footer?: string }) {
  const text = [args.heading, "", ...args.lines, "", `${args.buttonLabel}: ${args.buttonUrl}`, ...(args.footer ? ["", args.footer] : [])].join("\n");
  const html = `<!doctype html><html><body style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#171717;max-width:520px;margin:0 auto;padding:24px">
<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(args.heading)}</h1>
${args.lines.map((l) => `<p style="margin:0 0 12px;line-height:1.5">${escapeHtml(l)}</p>`).join("\n")}
<p style="margin:24px 0"><a href="${escapeHtml(args.buttonUrl)}" style="background:#2563eb;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;display:inline-block">${escapeHtml(args.buttonLabel)}</a></p>
<p style="margin:0 0 12px;font-size:13px;color:#525252">Or open this link: <a href="${escapeHtml(args.buttonUrl)}">${escapeHtml(args.buttonUrl)}</a></p>
${args.footer ? `<p style="margin:24px 0 0;font-size:13px;color:#737373">${escapeHtml(args.footer)}</p>` : ""}
</body></html>`;
  return { text, html };
}
