"use server";

import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { meetingAttendees, meetings, teamMembers } from "@huddle/db";
import { DateTime } from "luxon";
import { getMeetingDetail, toSeries } from "@/lib/calendar";
import { db } from "@/lib/db";
import { emailMeetingChange } from "@/lib/meeting-mail";
import { addActivity } from "@/lib/notify";
import { sendPush } from "@/lib/push";
import { endOfDayIn, isOccurrence, isValidZone, RECURRENCES, type Recurrence } from "@/lib/recurrence";
import { getMembership, requireUser } from "@/lib/session";
import type { FormState } from "./actions";

const MAX_DURATION_MS = 24 * 60 * 60_000;

const inputSchema = z
  .object({
    title: z.string().trim().min(1, "Give the meeting a title").max(120, "Title is too long (max 120)"),
    description: z.string().trim().max(2000, "Description is too long (max 2000)"),
    startsAt: z.iso.datetime({ message: "Choose a start time" }),
    endsAt: z.iso.datetime({ message: "Choose an end time" }),
  })
  .refine((v) => new Date(v.endsAt) > new Date(v.startsAt), { message: "The end must be after the start", path: ["endsAt"] })
  .refine((v) => new Date(v.endsAt).getTime() - new Date(v.startsAt).getTime() <= MAX_DURATION_MS, {
    message: "Meetings can last at most 24 hours",
    path: ["endsAt"],
  });

function parseForm(formData: FormData) {
  return inputSchema.safeParse({
    title: formData.get("title") ?? "",
    description: formData.get("description") ?? "",
    startsAt: formData.get("startsAt") ?? "",
    endsAt: formData.get("endsAt") ?? "",
  });
}

type RepeatInput = { recurrence: Recurrence | null; recurrenceUntil: Date | null; timeZone: string };

/** Reads and checks the repeat settings. The start must suit the rule in the organizer's zone. */
function parseRepeat(formData: FormData, start: Date): { value?: RepeatInput; error?: string } {
  const zoneRaw = String(formData.get("timeZone") ?? "UTC");
  const timeZone = isValidZone(zoneRaw) ? zoneRaw : "UTC";
  const raw = String(formData.get("recurrence") ?? "");
  if (!raw) return { value: { recurrence: null, recurrenceUntil: null, timeZone } };
  if (!(RECURRENCES as readonly string[]).includes(raw)) return { error: "Choose how often the meeting repeats" };
  const recurrence = raw as Recurrence;

  const local = DateTime.fromJSDate(start, { zone: timeZone });
  if (recurrence === "weekdays" && local.weekday > 5) return { error: "A weekday series must start on a weekday" };
  if (recurrence === "monthly" && local.day > 28) {
    return { error: "Monthly meetings must start on day 1–28, so every month has that date" };
  }

  const untilRaw = String(formData.get("until") ?? "");
  let recurrenceUntil: Date | null = null;
  if (untilRaw) {
    recurrenceUntil = endOfDayIn(untilRaw, timeZone);
    if (!recurrenceUntil) return { error: "Choose a valid end date" };
    if (recurrenceUntil < start) return { error: "The repeat end date must be on or after the first meeting" };
  }
  return { value: { recurrence, recurrenceUntil, timeZone } };
}

/** Keeps only ids that belong to team members; the organizer is always included separately. */
async function validAttendees(teamId: string, ids: string[], organizerId: string) {
  const wanted = [...new Set(ids)].filter((id) => id && id !== organizerId).slice(0, 200);
  if (wanted.length === 0) return [];
  const rows = await db
    .select({ id: teamMembers.userId })
    .from(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), inArray(teamMembers.userId, wanted)));
  return rows.map((r) => r.id);
}

async function tell(
  recipients: string[],
  type: "meeting_invite" | "meeting_updated" | "meeting_cancelled",
  m: { id: string; title: string; startsAt: Date | null },
  team: { id: string; slug: string },
  organizerName: string,
  /** Set when only one occurrence of a series is cancelled. */
  occurrence?: Date,
) {
  if (recipients.length === 0) return;
  const data = {
    teamId: team.id,
    teamSlug: team.slug,
    meetingId: m.id,
    title: m.title,
    startsAt: m.startsAt?.toISOString(),
    authorName: organizerName,
    preview: m.title,
    ...(occurrence ? { occurrence: occurrence.toISOString() } : {}),
  };
  for (const id of recipients) await addActivity(id, type, data);
  const verb = { meeting_invite: "invited you to", meeting_updated: "updated", meeting_cancelled: "cancelled" }[type];
  await sendPush(recipients, {
    title: `${organizerName} ${verb} a meeting`,
    body: m.title,
    url: `/t/${team.slug}/calendar/${m.id}`,
    tag: `meeting-${m.id}`,
  });
  await emailMeetingChange(m.id, recipients, occurrence ? "meeting_updated" : type, organizerName, team.slug, occurrence);
}

export async function createScheduledMeeting(slug: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) return { error: "You are not a member of this team" };

  const parsed = parseForm(formData);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const input = parsed.data;
  if (new Date(input.startsAt).getTime() < Date.now() - 5 * 60_000) {
    return { error: "The start time is in the past" };
  }

  const repeat = parseRepeat(formData, new Date(input.startsAt));
  if (!repeat.value) return { error: repeat.error };

  const team = membership.team;
  const everyone = formData.get("everyone") === "on";
  const requested = everyone
    ? (await db.select({ id: teamMembers.userId }).from(teamMembers).where(eq(teamMembers.teamId, team.id))).map((r) => r.id)
    : formData.getAll("attendee").map(String);
  const invitees = await validAttendees(team.id, requested, user.id);

  const meetingId = await db.transaction(async (tx) => {
    const [m] = await tx
      .insert(meetings)
      .values({
        teamId: team.id,
        title: input.title,
        description: input.description || null,
        roomName: `huddle-${randomUUID()}`,
        startsAt: new Date(input.startsAt),
        endsAt: new Date(input.endsAt),
        ...repeat.value,
        waitingRoom: formData.get("waitingRoom") === "on",
        createdBy: user.id,
      })
      .returning({ id: meetings.id });
    await tx.insert(meetingAttendees).values([
      { meetingId: m.id, userId: user.id, status: "accepted" as const },
      ...invitees.map((id) => ({ meetingId: m.id, userId: id, status: "pending" as const })),
    ]);
    return m.id;
  });

  await tell(invitees, "meeting_invite", { id: meetingId, title: input.title, startsAt: new Date(input.startsAt) }, team, user.name);
  revalidatePath(`/t/${slug}/calendar`);
  redirect(`/t/${slug}/calendar/${meetingId}`);
}

export async function updateScheduledMeeting(
  slug: string,
  meetingId: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership || !z.uuid().safeParse(meetingId).success) return { error: "Not found" };
  const detail = await getMeetingDetail(meetingId, user.id);
  if (!detail || detail.meeting.teamId !== membership.team.id) return { error: "Not found" };
  if (detail.meeting.createdBy !== user.id) return { error: "Only the organizer can edit this meeting" };
  if (detail.meeting.cancelledAt) return { error: "This meeting was cancelled" };

  const parsed = parseForm(formData);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const input = parsed.data;
  const newStart = new Date(input.startsAt);
  const newEnd = new Date(input.endsAt);
  const timeChanged =
    newStart.getTime() !== detail.meeting.startsAt!.getTime() || newEnd.getTime() !== (detail.meeting.endsAt?.getTime() ?? 0);
  if (timeChanged && newStart.getTime() < Date.now() - 5 * 60_000) return { error: "The start time is in the past" };
  const repeat = parseRepeat(formData, newStart);
  if (!repeat.value) return { error: repeat.error };
  const ruleChanged =
    repeat.value.recurrence !== detail.meeting.recurrence ||
    (repeat.value.recurrenceUntil?.getTime() ?? null) !== (detail.meeting.recurrenceUntil?.getTime() ?? null) ||
    (!!repeat.value.recurrence && repeat.value.timeZone !== detail.meeting.timeZone);

  const team = membership.team;
  const everyone = formData.get("everyone") === "on";
  const requested = everyone
    ? (await db.select({ id: teamMembers.userId }).from(teamMembers).where(eq(teamMembers.teamId, team.id))).map((r) => r.id)
    : formData.getAll("attendee").map(String);
  const wanted = await validAttendees(team.id, requested, user.id);

  const existing = detail.attendees.filter((a) => a.id !== user.id).map((a) => a.id);
  const added = wanted.filter((id) => !existing.includes(id));
  const removed = existing.filter((id) => !wanted.includes(id));
  const kept = wanted.filter((id) => existing.includes(id));

  await db.transaction(async (tx) => {
    await tx
      .update(meetings)
      .set({
        title: input.title,
        description: input.description || null,
        startsAt: newStart,
        endsAt: newEnd,
        ...repeat.value,
        waitingRoom: formData.get("waitingRoom") === "on",
        // A new time earns a new reminder; skipped dates belonged to the old schedule.
        ...(timeChanged || ruleChanged ? { reminderSentAt: null, reminderSentFor: null, skippedOccurrences: [] } : {}),
      })
      .where(eq(meetings.id, meetingId));
    if (removed.length) {
      await tx
        .delete(meetingAttendees)
        .where(and(eq(meetingAttendees.meetingId, meetingId), inArray(meetingAttendees.userId, removed)));
    }
    if (added.length) {
      await tx.insert(meetingAttendees).values(added.map((id) => ({ meetingId, userId: id, status: "pending" as const })));
    }
    if ((timeChanged || ruleChanged) && kept.length) {
      // Earlier answers were for the old time.
      await tx
        .update(meetingAttendees)
        .set({ status: "pending" })
        .where(and(eq(meetingAttendees.meetingId, meetingId), inArray(meetingAttendees.userId, kept)));
    }
  });

  const snapshot = { id: meetingId, title: input.title, startsAt: newStart };
  await tell(added, "meeting_invite", snapshot, team, user.name);
  if (timeChanged || ruleChanged || input.title !== detail.meeting.title) await tell(kept, "meeting_updated", snapshot, team, user.name);
  revalidatePath(`/t/${slug}/calendar`);
  redirect(`/t/${slug}/calendar/${meetingId}`);
}

export async function cancelScheduledMeeting(slug: string, meetingId: string) {
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership || !z.uuid().safeParse(meetingId).success) throw new Error("Not found");
  const detail = await getMeetingDetail(meetingId, user.id);
  if (!detail || detail.meeting.teamId !== membership.team.id) throw new Error("Not found");
  if (detail.meeting.createdBy !== user.id) throw new Error("Only the organizer can cancel this meeting");
  if (detail.meeting.cancelledAt) redirect(`/t/${slug}/calendar`);

  await db.update(meetings).set({ cancelledAt: new Date() }).where(eq(meetings.id, meetingId));
  await tell(
    detail.attendees.filter((a) => a.id !== user.id).map((a) => a.id),
    "meeting_cancelled",
    { id: meetingId, title: detail.meeting.title, startsAt: detail.meeting.startsAt },
    membership.team,
    user.name,
  );
  revalidatePath(`/t/${slug}/calendar`);
  redirect(`/t/${slug}/calendar`);
}

/** Cancels one occurrence of a series; the rest of the series is unchanged. */
export async function cancelOccurrence(slug: string, meetingId: string, atIso: string) {
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership || !z.uuid().safeParse(meetingId).success || !z.iso.datetime().safeParse(atIso).success) throw new Error("Not found");
  const detail = await getMeetingDetail(meetingId, user.id);
  if (!detail || detail.meeting.teamId !== membership.team.id || !detail.meeting.recurrence) throw new Error("Not found");
  if (detail.meeting.createdBy !== user.id) throw new Error("Only the organizer can cancel this meeting");

  const at = new Date(atIso);
  if (!isOccurrence(toSeries(detail.meeting), at)) redirect(`/t/${slug}/calendar/${meetingId}`);
  await db
    .update(meetings)
    .set({ skippedOccurrences: [...detail.meeting.skippedOccurrences, at.toISOString()] })
    .where(eq(meetings.id, meetingId));

  await tell(
    detail.attendees.filter((a) => a.id !== user.id).map((a) => a.id),
    "meeting_cancelled",
    { id: meetingId, title: detail.meeting.title, startsAt: at },
    membership.team,
    user.name,
    at,
  );
  revalidatePath(`/t/${slug}/calendar`);
  redirect(`/t/${slug}/calendar`);
}

const rsvpSchema = z.enum(["accepted", "declined", "tentative"]);

export async function respondToMeeting(slug: string, meetingId: string, status: string) {
  const user = await requireUser();
  const parsed = rsvpSchema.safeParse(status);
  const membership = await getMembership(user.id, slug);
  if (!parsed.success || !membership || !z.uuid().safeParse(meetingId).success) throw new Error("Not found");

  const detail = await getMeetingDetail(meetingId, user.id);
  if (!detail || detail.meeting.teamId !== membership.team.id || detail.meeting.cancelledAt) throw new Error("Not found");

  await db
    .update(meetingAttendees)
    .set({ status: parsed.data })
    .where(and(eq(meetingAttendees.meetingId, meetingId), eq(meetingAttendees.userId, user.id)));
  revalidatePath(`/t/${slug}/calendar`);
}
