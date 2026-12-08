"use server";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { teamInvitations, teamMembers, user } from "@huddle/db";
import { db } from "@/lib/db";
import { findOpenInvitation, INVITE_TTL_DAYS, newInviteToken } from "@/lib/invitations";
import { appUrl, emailConfigured, sendMail, simpleEmail } from "@/lib/mailer";
import { hit, tooFast } from "@/lib/rate-limit";
import { getMembership, requireUser } from "@/lib/session";

export type InviteState = { error?: string; sent?: string[]; skipped?: string[]; failed?: string[] } | undefined;

const MAX_PER_REQUEST = 20;
const emailSchema = z.email();

/** Emails single-use invitation links. Team owners and admins only. */
export async function inviteByEmail(slug: string, _prev: InviteState, formData: FormData): Promise<InviteState> {
  const me = await requireUser();
  const membership = await getMembership(me.id, slug);
  if (!membership) return { error: "You are not a member of this team" };
  if (membership.role !== "owner" && membership.role !== "admin") return { error: "Only team owners and admins can invite people" };

  const raw = String(formData.get("emails") ?? "");
  const emails = [...new Set(raw.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (emails.length === 0) return { error: "Enter at least one email address" };
  if (emails.length > MAX_PER_REQUEST) return { error: `Invite at most ${MAX_PER_REQUEST} people at a time` };
  const invalid = emails.filter((e) => !emailSchema.safeParse(e).success);
  if (invalid.length) return { error: `Not a valid email: ${invalid.join(", ")}` };

  const team = membership.team;
  const existing = await db
    .select({ email: user.email })
    .from(teamMembers)
    .innerJoin(user, eq(user.id, teamMembers.userId))
    .where(and(eq(teamMembers.teamId, team.id), inArray(sql`lower(${user.email})`, emails)));
  const members = new Set(existing.map((r) => r.email.toLowerCase()));

  const toSend = emails.filter((e) => !members.has(e));
  // Each address counts, so one request can't send a flood of email.
  const allowed = hit("invite", me.id, { cost: Math.max(1, toSend.length) });
  if (!allowed.ok) return { error: tooFast("sending invitations", allowed.retryAfterMs) };

  const sent: string[] = [];
  const failed: string[] = [];
  for (const email of toSend) {
    // A new invite replaces any older pending one for the same address.
    await db
      .delete(teamInvitations)
      .where(and(eq(teamInvitations.teamId, team.id), eq(teamInvitations.email, email), isNull(teamInvitations.acceptedAt)));
    const { token, tokenHash } = newInviteToken();
    await db.insert(teamInvitations).values({
      teamId: team.id,
      email,
      tokenHash,
      invitedBy: me.id,
      expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60_000),
    });
    const { text, html } = simpleEmail({
      heading: `${me.name} invited you to ${team.name} on Huddle`,
      lines: [`Join ${team.name} to chat with the team and take part in meetings.`, `The invitation works once and expires in ${INVITE_TTL_DAYS} days.`],
      buttonLabel: `Join ${team.name}`,
      buttonUrl: `${appUrl()}/invite/${token}`,
      footer: "If you weren't expecting this, you can ignore it.",
    });
    const ok = await sendMail({ to: email, subject: `${me.name} invited you to ${team.name}`, text, html });
    // In development without SMTP the email is printed to the server log, which counts as delivered.
    if (ok || (!emailConfigured() && process.env.NODE_ENV !== "production")) sent.push(email);
    else failed.push(email);
  }
  return { sent, skipped: [...members].filter((e) => emails.includes(e)), failed };
}

export async function acceptInvitation(token: string) {
  const me = await requireUser(`/invite/${token}`);
  const found = await findOpenInvitation(token);
  if (!found) redirect(`/invite/${encodeURIComponent(token)}`);

  // Claim the invitation atomically so it can only be used once.
  const claimed = await db
    .update(teamInvitations)
    .set({ acceptedAt: new Date(), acceptedBy: me.id })
    .where(and(eq(teamInvitations.id, found.invitation.id), isNull(teamInvitations.acceptedAt)))
    .returning({ teamId: teamInvitations.teamId });
  if (claimed.length === 0) redirect(`/invite/${encodeURIComponent(token)}`);

  await db.insert(teamMembers).values({ teamId: found.invitation.teamId, userId: me.id, role: "member" }).onConflictDoNothing();
  revalidatePath("/teams");
  redirect(`/t/${found.teamSlug}`);
}
