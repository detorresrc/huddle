import "server-only";
import { sql } from "drizzle-orm";
import { canAccessChannel } from "@huddle/db";
import { db } from "./db";
import { describeAttachments } from "./describe-files";
import { toPlainText } from "./format";
import { addActivity } from "./notify";
import { sendPush } from "./push";

/**
 * Delivers "remind me about this message" reminders that are due: an activity item and a push.
 * Claiming is atomic, so several app instances never send one twice.
 */
export async function runMessageReminders() {
  const due = await db.execute<{
    user_id: string;
    message_id: string;
    channel_id: string;
    channel_name: string;
    channel_type: string;
    team_id: string;
    team_slug: string;
    body: string;
    author_name: string;
  }>(sql`
    with claimed as (
      update reminders set sent_at = now()
      where id in (select id from reminders where sent_at is null and remind_at <= now() order by remind_at limit 100 for update skip locked)
      returning user_id, message_id
    )
    select c.user_id, m.id as message_id, m.channel_id, ch.name as channel_name, ch.type as channel_type,
           t.id as team_id, t.slug as team_slug, m.body, u.name as author_name
    from claimed c
    join messages m on m.id = c.message_id and m.deleted_at is null
    join channels ch on ch.id = m.channel_id
    join teams t on t.id = ch.team_id
    join "user" u on u.id = m.author_id
  `);

  for (const r of due) {
    try {
      // They may have left the channel since.
      if (!(await canAccessChannel(db, r.user_id, r.channel_id))) continue;
      const fileRows = r.body
        ? []
        : await db.execute<{ name: string; mime_type: string; duration_ms: number | null }>(
            sql`select name, mime_type, duration_ms from files where message_id = ${r.message_id}`,
          );
      const text = r.body
        ? toPlainText(r.body).replace(/\s+/g, " ").trim().slice(0, 140)
        : describeAttachments([...fileRows].map((f) => ({ name: f.name, mimeType: f.mime_type, durationMs: f.duration_ms })));
      const where = r.channel_type === "dm" ? "a direct message" : `#${r.channel_name}`;
      await addActivity(r.user_id, "reminder", {
        teamId: r.team_id,
        teamSlug: r.team_slug,
        channelId: r.channel_id,
        channelName: r.channel_type === "dm" ? null : r.channel_name,
        messageId: r.message_id,
        authorName: r.author_name,
        preview: text,
      });
      await sendPush([r.user_id], {
        title: "Reminder",
        body: `${r.author_name} in ${where}: ${text}`,
        url: `/t/${r.team_slug}/c/${r.channel_id}?m=${r.message_id}`,
        tag: `reminder-${r.message_id}`,
      });
    } catch (err) {
      console.error("message reminder failed", r.message_id, err);
    }
  }
  return due.length;
}
