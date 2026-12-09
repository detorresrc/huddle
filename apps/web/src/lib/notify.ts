import "server-only";
import { and, eq, inArray, ne } from "drizzle-orm";
import { channelMembers, channels, messages, notifications, teamMembers, teams, user, userPreferences } from "@huddle/db";
import { BUZZ_TEXT, userTopic, type MessageDTO } from "@huddle/shared/events";
import { db } from "./db";
import { sendPush } from "./push";
import { publish } from "./realtime";
import { getUnreadActivityCount } from "./unread";
import { toPlainText } from "./format";

const PREVIEW_LENGTH = 140;

const preview = (body: string) => {
  const text = toPlainText(body).replace(/\s+/g, " ").trim();
  return text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH)}…` : text;
};

/** "📷 Photo", "📷 3 photos", "🎤 Voice message (0:12)", or the file names. */
export function describeFiles(files: { name: string; mimeType: string; durationMs?: number | null }[]) {
  const photos = files.filter((f) => f.mimeType.startsWith("image/")).length;
  const voice = files.find((f) => f.mimeType.startsWith("audio/") && f.durationMs);
  if (voice && files.length === 1) {
    const s = Math.round(voice.durationMs! / 1000);
    return `🎤 Voice message (${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")})`;
  }
  if (photos === files.length) return photos === 1 ? "📷 Photo" : `📷 ${photos} photos`;
  return `Sent ${files.length === 1 ? "a file" : "files"}: ${files.map((f) => f.name).join(", ")}`.slice(0, PREVIEW_LENGTH);
}

/** Ids of team members whose name appears as `@Name` in the text. */
export function findMentions(body: string, people: { id: string; name: string }[]) {
  const lower = body.toLowerCase();
  return people
    .filter((p) => {
      const needle = `@${p.name.toLowerCase()}`;
      let from = 0;
      for (;;) {
        const i = lower.indexOf(needle, from);
        if (i === -1) return false;
        const before = i === 0 ? " " : lower[i - 1];
        const after = lower[i + needle.length] ?? " ";
        if (/\s|[(\[{]/.test(before) && !/[\p{L}\p{N}_]/u.test(after)) return true;
        from = i + 1;
      }
    })
    .map((p) => p.id);
}

export async function addActivity(
  userId: string,
  type: "mention" | "thread_reply" | "reaction" | "meeting_invite" | "meeting_updated" | "meeting_cancelled" | "meeting_starting",
  data: Record<string, unknown>,
) {
  await db.insert(notifications).values({ userId, type, data });
  await publish(userTopic(userId), { type: "notification.created", unread: await getUnreadActivityCount(userId) });
}

/**
 * Fans a newly posted message out to the people who should hear about it:
 * unread badges for everyone who can see the channel, activity items for mentions
 * and thread replies, and web push for DMs, mentions and replies.
 * Runs after the message is stored; failures are logged and never block the sender.
 */
export async function notifyNewMessage(message: MessageDTO) {
  try {
    const [channel] = await db.select().from(channels).where(eq(channels.id, message.channelId)).limit(1);
    if (!channel) return;
    const [team] = await db.select({ slug: teams.slug }).from(teams).where(eq(teams.id, channel.teamId)).limit(1);

    const teamPeople = await db
      .select({ id: user.id, name: user.name })
      .from(teamMembers)
      .innerJoin(user, eq(user.id, teamMembers.userId))
      .where(eq(teamMembers.teamId, channel.teamId));

    let audience: string[];
    if (channel.type === "public") {
      audience = teamPeople.map((p) => p.id);
    } else {
      const rows = await db
        .select({ id: channelMembers.userId })
        .from(channelMembers)
        .where(and(eq(channelMembers.channelId, channel.id), ne(channelMembers.userId, message.authorId)));
      audience = rows.map((r) => r.id);
    }
    audience = audience.filter((id) => id !== message.authorId);
    if (audience.length === 0) return;

    if (message.kind === "buzz") {
      await notifyBuzz(message, channel, team.slug, audience);
      return;
    }

    // Only people who can see the channel can be notified about it.
    const mentioned = new Set(findMentions(message.body, teamPeople.filter((p) => audience.includes(p.id))));
    const text = message.body ? preview(message.body) : describeFiles(message.files);
    const url = `/t/${team.slug}/c/${channel.id}`;

    // 1. Unread badges (one publish per mention/non-mention group).
    const plain = audience.filter((id) => !mentioned.has(id));
    const base = {
      type: "message.notify" as const,
      channelId: channel.id,
      authorId: message.authorId,
      authorName: message.authorName,
      preview: text,
    };
    await Promise.all([
      plain.length ? publish(plain.map(userTopic), { ...base, mention: false }) : undefined,
      mentioned.size ? publish([...mentioned].map(userTopic), { ...base, mention: true }) : undefined,
    ]);

    // 2. Activity feed.
    const activityData = {
      teamId: channel.teamId,
      teamSlug: team.slug,
      channelId: channel.id,
      channelName: channel.type === "dm" ? null : channel.name,
      messageId: message.id,
      threadRootId: message.threadRootId,
      authorName: message.authorName,
      preview: text,
    };
    const activityRecipients = new Set<string>();
    for (const id of mentioned) {
      activityRecipients.add(id);
      await addActivity(id, "mention", activityData);
    }
    let replyTarget: string | undefined;
    if (message.threadRootId) {
      const [root] = await db
        .select({ authorId: messages.authorId })
        .from(messages)
        .where(eq(messages.id, message.threadRootId))
        .limit(1);
      replyTarget = root?.authorId;
      if (replyTarget && replyTarget !== message.authorId && audience.includes(replyTarget) && !mentioned.has(replyTarget)) {
        activityRecipients.add(replyTarget);
        await addActivity(replyTarget, "thread_reply", activityData);
      }
    }

    // 3. Web push.
    const pushJobs: Promise<void>[] = [];
    if (mentioned.size) {
      const where = channel.type === "dm" ? "in a direct message" : `in #${channel.name}`;
      pushJobs.push(sendPush([...mentioned], { title: `${message.authorName} mentioned you ${where}`, body: text, url, tag: channel.id }));
    }
    if (replyTarget && activityRecipients.has(replyTarget) && !mentioned.has(replyTarget)) {
      pushJobs.push(sendPush([replyTarget], { title: `${message.authorName} replied to your message`, body: text, url, tag: channel.id }));
    }
    if (channel.type === "dm") {
      // A muted conversation still notifies about mentions (above), not every message.
      const mutedRows = await db
        .select({ id: channelMembers.userId })
        .from(channelMembers)
        .where(and(eq(channelMembers.channelId, channel.id), eq(channelMembers.muted, true)));
      const muted = new Set(mutedRows.map((r) => r.id));
      const others = audience.filter((id) => !mentioned.has(id) && !muted.has(id));
      pushJobs.push(sendPush(others, { title: message.authorName, body: text, url, tag: channel.id }));
    }
    await Promise.all(pushJobs);
  } catch (err) {
    console.error("notify error", err);
  }
}

/** Tells a message's author someone reacted. Skips self-reactions. */
export async function notifyReaction(args: {
  messageId: string;
  channelId: string;
  reactorId: string;
  reactorName: string;
  emoji: string;
}) {
  try {
    const [msg] = await db
      .select({ authorId: messages.authorId, body: messages.body, channelId: messages.channelId })
      .from(messages)
      .where(eq(messages.id, args.messageId))
      .limit(1);
    if (!msg || msg.authorId === args.reactorId) return;
    const [channel] = await db.select().from(channels).where(eq(channels.id, args.channelId)).limit(1);
    const [team] = await db.select({ slug: teams.slug }).from(teams).where(eq(teams.id, channel.teamId)).limit(1);
    await addActivity(msg.authorId, "reaction", {
      teamId: channel.teamId,
      teamSlug: team.slug,
      channelId: channel.id,
      channelName: channel.type === "dm" ? null : channel.name,
      messageId: args.messageId,
      authorName: args.reactorName,
      emoji: args.emoji,
      preview: preview(msg.body),
    });
  } catch (err) {
    console.error("notify reaction error", err);
  }
}

/**
 * A Buzz reaches everyone in the conversation: the sidebar counts it, and people who haven't
 * muted the conversation or paused notifications feel it (shake and sound) and get a push.
 */
async function notifyBuzz(
  message: MessageDTO,
  channel: { id: string; name: string; type: string },
  teamSlug: string,
  audience: string[],
) {
  const where = channel.type === "dm" ? "a direct message" : `#${channel.name}`;
  const prefs = await db
    .select({ userId: channelMembers.userId, muted: channelMembers.muted })
    .from(channelMembers)
    .where(eq(channelMembers.channelId, channel.id));
  const muted = new Set(prefs.filter((p) => p.muted).map((p) => p.userId));
  const now = new Date();
  const paused = new Set(
    (
      await db
        .select({ userId: userPreferences.userId, dndUntil: userPreferences.dndUntil })
        .from(userPreferences)
        .where(inArray(userPreferences.userId, audience))
    )
      .filter((p) => p.dndUntil && p.dndUntil > now)
      .map((p) => p.userId),
  );
  const feel = audience.filter((id) => !muted.has(id) && !paused.has(id));
  const quiet = audience.filter((id) => !feel.includes(id));
  const base = {
    type: "message.notify" as const,
    channelId: channel.id,
    authorId: message.authorId,
    authorName: message.authorName,
    preview: BUZZ_TEXT,
    mention: false,
    where,
  };
  await Promise.all([
    feel.length ? publish(feel.map(userTopic), { ...base, buzz: true }) : undefined,
    quiet.length ? publish(quiet.map(userTopic), base) : undefined,
  ]);
  // sendPush itself skips quiet hours.
  await sendPush(feel, {
    title: `${message.authorName} buzzed you`,
    body: `${BUZZ_TEXT} in ${where}`,
    url: `/t/${teamSlug}/c/${channel.id}`,
    tag: `buzz-${channel.id}`,
  });
}
