import "server-only";
import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { channelMembers, channels, files, meetingAttendees, meetings, notifications, teamInvitations, teamMembers, teams, user } from "@huddle/db";
import { presenceTopic, userTopic } from "@huddle/shared/events";
import { db } from "./db";
import { roomService } from "./livekit";
import { publish, revokeChannels, revokeTopics } from "./realtime";
import { removeFile } from "./storage";

export type Role = "owner" | "admin" | "member";

/**
 * Who may do what to whom. The owner manages everyone; admins manage members only.
 * Nobody manages themselves here (leaving is separate).
 */
export const can = {
  changeRoles: (actor: Role) => actor === "owner",
  transfer: (actor: Role) => actor === "owner",
  remove: (actor: Role, target: Role) => actor === "owner" ? target !== "owner" : actor === "admin" && target === "member",
  manageInvites: (actor: Role) => actor === "owner" || actor === "admin",
  rename: (actor: Role) => actor === "owner" || actor === "admin",
  delete: (actor: Role) => actor === "owner",
};

export async function listMembers(teamId: string) {
  return db
    .select({ id: user.id, name: user.name, email: user.email, image: user.image, role: teamMembers.role, joinedAt: teamMembers.joinedAt })
    .from(teamMembers)
    .innerJoin(user, eq(user.id, teamMembers.userId))
    .where(eq(teamMembers.teamId, teamId))
    .orderBy(asc(user.name));
}

export async function listPendingInvitations(teamId: string) {
  return db
    .select({ id: teamInvitations.id, email: teamInvitations.email, expiresAt: teamInvitations.expiresAt, invitedBy: user.name })
    .from(teamInvitations)
    .innerJoin(user, eq(user.id, teamInvitations.invitedBy))
    .where(and(eq(teamInvitations.teamId, teamId), isNull(teamInvitations.acceptedAt), gt(teamInvitations.expiresAt, new Date())))
    .orderBy(asc(teamInvitations.email));
}

async function teamChannelIds(teamId: string) {
  return (await db.select({ id: channels.id }).from(channels).where(eq(channels.teamId, teamId))).map((c) => c.id);
}

/** Drops someone from any of the team's calls that are running now. Best effort. */
async function leaveTeamCalls(teamId: string, userIds: string[]) {
  try {
    const rooms = (await db.select({ room: meetings.roomName }).from(meetings).where(eq(meetings.teamId, teamId))).map((r) => r.room);
    if (rooms.length === 0) return;
    const live = await roomService().listRooms(rooms);
    for (const room of live) {
      for (const id of userIds) await roomService().removeParticipant(room.name, id).catch(() => {});
    }
  } catch {
    /* LiveKit unreachable: their call token expires within the hour anyway */
  }
}

/**
 * Takes someone out of a team: membership, private channels and conversations, meeting invites,
 * live connections and running calls. Their past messages stay.
 */
export async function removeFromTeam(teamId: string, userId: string) {
  const channelIds = await teamChannelIds(teamId);
  const meetingIds = (await db.select({ id: meetings.id }).from(meetings).where(eq(meetings.teamId, teamId))).map((m) => m.id);
  await db.transaction(async (tx) => {
    await tx.delete(teamMembers).where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)));
    // Rejoining later must not quietly restore access to private channels and conversations.
    if (channelIds.length) await tx.delete(channelMembers).where(and(eq(channelMembers.userId, userId), inArray(channelMembers.channelId, channelIds)));
    if (meetingIds.length) await tx.delete(meetingAttendees).where(and(eq(meetingAttendees.userId, userId), inArray(meetingAttendees.meetingId, meetingIds)));
    // Their activity feed would otherwise keep counting items from a team they can't open.
    await tx.delete(notifications).where(and(eq(notifications.userId, userId), sql`${notifications.data}->>'teamId' = ${teamId}`));
  });
  await revokeChannels(userId, channelIds);
  await revokeTopics(userId, [presenceTopic(teamId)]);
  await publish(userTopic(userId), { type: "channels.changed" });
  await leaveTeamCalls(teamId, [userId]);
}

/** Deletes a team and everything in it, including uploaded files on disk. */
export async function deleteTeamCompletely(teamId: string, teamName: string) {
  const channelIds = await teamChannelIds(teamId);
  const memberIds = (await db.select({ id: teamMembers.userId }).from(teamMembers).where(eq(teamMembers.teamId, teamId))).map((m) => m.id);
  const storageKeys = channelIds.length
    ? (await db.select({ key: files.storageKey, thumb: files.thumbKey }).from(files).where(inArray(files.channelId, channelIds))).flatMap((f) =>
        f.thumb ? [f.key, f.thumb] : [f.key],
      )
    : [];
  await leaveTeamCalls(teamId, memberIds);
  await db.transaction(async (tx) => {
    // Channels, messages, files, meetings, invitations and memberships cascade from the team.
    await tx.delete(teams).where(eq(teams.id, teamId));
    // Activity items only point at the team by id, so they go separately.
    await tx.delete(notifications).where(sql`${notifications.data}->>'teamId' = ${teamId}`);
  });
  for (const key of storageKeys) await removeFile(key).catch((e) => console.error("file delete failed", e));
  for (const id of memberIds) {
    await revokeChannels(id, channelIds);
    await revokeTopics(id, [presenceTopic(teamId)]);
  }
  if (memberIds.length) await publish(memberIds.map(userTopic), { type: "channels.changed" });
  console.log(JSON.stringify({ level: "info", time: new Date().toISOString(), message: "team deleted", teamId, teamName, files: storageKeys.length }));
}
