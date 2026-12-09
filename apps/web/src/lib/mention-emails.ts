import "server-only";
import { sql } from "drizzle-orm";
import { TransactionRollbackError } from "drizzle-orm/errors";
import { db } from "./db";
import { appUrl, emailConfigured, escapeHtml, sendMail } from "./mailer";

/** A whole number of minutes from the environment, or the default when unset or invalid. */
function minutes(value: string | undefined, fallback: number) {
  const n = Number(value);
  return value !== undefined && value !== "" && Number.isInteger(n) && n >= 0 && n <= 10_080 ? n : fallback;
}

/** A mention is emailed once it has stayed unread this long. */
const DELAY_MINUTES = minutes(process.env.MENTION_EMAIL_DELAY_MINUTES, 15);
/** At most one mention email per person in this window. Later mentions wait and arrive together. */
const INTERVAL_MINUTES = minutes(process.env.MENTION_EMAIL_INTERVAL_MINUTES, 60);
/** Older unread mentions are left alone. */
const MAX_AGE_HOURS = 72;
const MAX_PER_EMAIL = 20;

/**
 * A mention still needs an email when nobody has marked it read, it is old enough, the person
 * hasn't opened the channel since, the message still exists, and they can still read the channel.
 */
const due = (n: string) => sql.raw(`
  ${n}.type = 'mention'
  and ${n}.emailed_at is null
  and ${n}.read_at is null
  and ${n}.created_at <= now() - make_interval(mins => ${DELAY_MINUTES})
  and ${n}.created_at > now() - make_interval(hours => ${MAX_AGE_HOURS})
  and not exists (
    select 1 from channel_members cm
    where cm.channel_id = (${n}.data->>'channelId')::uuid and cm.user_id = ${n}.user_id and cm.last_read_at >= ${n}.created_at
  )
  and exists (select 1 from messages m where m.id = (${n}.data->>'messageId')::uuid and m.deleted_at is null)
  and exists (
    select 1 from channels c
    join team_members tm on tm.team_id = c.team_id and tm.user_id = ${n}.user_id
    where c.id = (${n}.data->>'channelId')::uuid
      and (c.type = 'public' or exists (select 1 from channel_members cm2 where cm2.channel_id = c.id and cm2.user_id = ${n}.user_id))
  )`);

type Claimed = { id: string; data: Record<string, string | null>; created_at: Date };

/** Sends "you were mentioned" emails that are due. Safe to run from several app instances at once. */
export async function runMentionEmails() {
  if (!emailConfigured()) return 0;

  const candidates = await db.execute<{ user_id: string }>(sql`
    select distinct n.user_id from notifications n
    left join user_preferences p on p.user_id = n.user_id
    where ${due("n")}
      and coalesce(p.email_mentions, true)
      -- Do not disturb holds mention emails until it ends.
      and not (coalesce(p.availability, '') = 'dnd' and (p.availability_until is null or p.availability_until > now()))
      and (p.last_mention_email_at is null or p.last_mention_email_at <= now() - make_interval(mins => ${INTERVAL_MINUTES}))
    limit 100
  `);

  let sent = 0;
  for (const { user_id: userId } of candidates) {
    try {
      if (await emailOne(userId)) sent++;
    } catch (err) {
      console.error("mention email failed", userId, err);
    }
  }
  return sent;
}

async function emailOne(userId: string) {
  const claimed = await db.transaction(async (tx) => {
    // Take this person's hourly slot. Another instance that got here first wins; this one skips.
    const slot = await tx.execute(sql`
      insert into user_preferences (user_id, last_mention_email_at) values (${userId}, now())
      on conflict (user_id) do update set last_mention_email_at = now()
      where user_preferences.email_mentions
        and not (coalesce(user_preferences.availability, '') = 'dnd'
                 and (user_preferences.availability_until is null or user_preferences.availability_until > now()))
        and (user_preferences.last_mention_email_at is null
             or user_preferences.last_mention_email_at <= now() - make_interval(mins => ${INTERVAL_MINUTES}))
      returning user_id
    `);
    if (slot.length === 0) return null;

    const rows = await tx.execute<Claimed>(sql`
      update notifications n set emailed_at = now()
      where n.id in (
        select n.id from notifications n
        where n.user_id = ${userId} and ${due("n")}
        order by n.created_at
        limit ${MAX_PER_EMAIL}
        for update skip locked
      )
      returning n.id, n.data, n.created_at
    `);
    if (rows.length === 0) {
      tx.rollback(); // nothing to send: give the slot back
    }
    return [...rows];
  }).catch((err) => {
    if (err instanceof TransactionRollbackError) return null;
    throw err;
  });
  if (!claimed?.length) return false;

  const [person] = await db.execute<{ email: string; name: string }>(sql`select email, name from "user" where id = ${userId}`);
  if (!person) return false;

  const mail = mentionEmail(person.name, claimed.sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at)));
  await sendMail({ to: person.email, ...mail });
  return true;
}

export function mentionEmail(name: string, items: Pick<Claimed, "data">[]) {
  const base = appUrl();
  const link = (d: Claimed["data"]) => `${base}/t/${d.teamSlug}/c/${d.channelId}?m=${d.messageId}`;
  const where = (d: Claimed["data"]) => (d.channelName ? `#${d.channelName}` : "a direct message");
  const first = items[0].data;
  const subject =
    items.length === 1
      ? `${first.authorName} mentioned you in ${where(first)}`
      : `You were mentioned ${items.length} times in Huddle`;
  const profile = `${base}/profile`;

  const text = [
    `Hi ${name},`,
    "",
    items.length === 1 ? "You have a mention you haven't read yet:" : "You have mentions you haven't read yet:",
    "",
    ...items.flatMap(({ data: d }) => [`${d.authorName} in ${where(d)}: ${d.preview ?? ""}`, link(d), ""]),
    `To stop these emails, turn them off in your profile: ${profile}`,
  ].join("\n");

  const html = `<!doctype html><html><body style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#171717;max-width:560px;margin:0 auto;padding:24px">
<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(subject)}</h1>
<p style="margin:0 0 16px">Hi ${escapeHtml(name)}, ${items.length === 1 ? "you have a mention you haven't read yet." : "you have mentions you haven't read yet."}</p>
${items
  .map(
    ({ data: d }) => `<div style="border:1px solid #e5e5e5;border-radius:8px;padding:12px;margin:0 0 12px">
<p style="margin:0 0 4px;font-size:13px;color:#525252"><strong style="color:#171717">${escapeHtml(d.authorName ?? "")}</strong> in ${escapeHtml(where(d))}</p>
<p style="margin:0 0 8px;line-height:1.5">${escapeHtml(d.preview ?? "")}</p>
<a href="${escapeHtml(link(d))}" style="color:#2563eb">Open message</a></div>`,
  )
  .join("\n")}
<p style="margin:24px 0 0;font-size:13px;color:#737373">You get this when a mention stays unread for ${DELAY_MINUTES} minutes, at most once an hour. <a href="${escapeHtml(profile)}" style="color:#737373">Turn these emails off</a>.</p>
</body></html>`;
  return { subject, text, html };
}
