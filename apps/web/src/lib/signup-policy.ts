import "server-only";
import { eq, sql } from "drizzle-orm";
import { teams, user } from "@huddle/db";
import { db } from "./db";
import { findOpenInvitation } from "./invitations";

/**
 * Who may create an account and who may create teams. Settings (deploy/.env):
 *
 *   SIGNUP_MODE=invite   (default) only people with a team invite link or email invitation
 *   SIGNUP_MODE=open     anyone who finds the site
 *   SIGNUP_ALLOWED_DOMAINS=example.com,example.org   these addresses may always sign up
 *   ADMIN_EMAILS=you@example.com                      server admins: may always sign up
 *   TEAM_CREATION=anyone (default) | admins            who may create new teams
 *
 * The very first account on a new server can always be created, so setup works.
 */

const list = (v: string | undefined) =>
  (v ?? "")
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);

export const signupMode = (): "invite" | "open" => (process.env.SIGNUP_MODE?.trim().toLowerCase() === "open" ? "open" : "invite");
export const allowedDomains = () => list(process.env.SIGNUP_ALLOWED_DOMAINS);
export const adminEmails = () => list(process.env.ADMIN_EMAILS);
export const isServerAdmin = (email: string) => adminEmails().includes(email.trim().toLowerCase());

const domainOf = (email: string) => email.trim().toLowerCase().split("@").pop() ?? "";

/** The invite a sign-up came from: `/join/<code>` or `/invite/<token>` (optionally a full URL). */
export function inviteFromPath(path: string | null | undefined): { kind: "code" | "token"; value: string } | null {
  if (!path) return null;
  let pathname = path;
  try {
    pathname = new URL(path, "http://x").pathname;
  } catch {
    return null;
  }
  const m = /^\/(join|invite)\/([A-Za-z0-9_-]{8,64})\/?$/.exec(pathname);
  return m ? { kind: m[1] === "join" ? "code" : "token", value: m[2] } : null;
}

async function inviteIsValid(invite: { kind: "code" | "token"; value: string }) {
  if (invite.kind === "token") return !!(await findOpenInvitation(invite.value));
  const [team] = await db.select({ id: teams.id }).from(teams).where(eq(teams.inviteCode, invite.value)).limit(1);
  return !!team;
}

async function noAccountsYet() {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(user);
  return (row?.n ?? 0) === 0;
}

/** Whether this address may create an account, given the page the person came from. */
export async function canSignUp(email: string, fromPath?: string | null): Promise<boolean> {
  if (signupMode() === "open") return true;
  if (isServerAdmin(email)) return true;
  if (allowedDomains().includes(domainOf(email))) return true;
  const invite = inviteFromPath(fromPath);
  if (invite && (await inviteIsValid(invite))) return true;
  return noAccountsYet();
}

/** What the sign-up page should offer when there is no invite. */
export async function signupAvailability(fromPath?: string | null) {
  if (signupMode() === "open") return { open: true as const };
  const invite = inviteFromPath(fromPath);
  if (invite && (await inviteIsValid(invite))) return { open: true as const };
  if (await noAccountsYet()) return { open: true as const, firstAccount: true };
  return { open: false as const, domains: allowedDomains() };
}

export const SIGNUP_CLOSED_MESSAGE = "Sign-ups on this server are by invitation. Ask a team owner for an invite link.";

export async function canCreateTeams(email: string) {
  return process.env.TEAM_CREATION?.trim().toLowerCase() !== "admins" || isServerAdmin(email);
}
