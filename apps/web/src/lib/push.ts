import "server-only";
import { eq, inArray } from "drizzle-orm";
import { generateVAPIDKeys, sendNotification } from "web-push";
import { appSettings, pushSubscriptions, userPreferences } from "@huddle/db";
import { db } from "./db";
import { shouldHoldPush } from "./quiet";

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

let vapid: { publicKey: string; privateKey: string } | undefined;

/** VAPID keys are generated once and stored in Postgres, so no setup step is needed. */
export async function getVapidKeys() {
  if (vapid) return vapid;
  const read = async () => {
    const rows = await db.select().from(appSettings).where(inArray(appSettings.key, ["vapid_public", "vapid_private"]));
    const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return m.vapid_public && m.vapid_private ? { publicKey: m.vapid_public, privateKey: m.vapid_private } : undefined;
  };
  vapid = await read();
  if (!vapid) {
    const fresh = generateVAPIDKeys();
    // If two servers race, onConflictDoNothing keeps the first pair and we re-read it.
    await db
      .insert(appSettings)
      .values([
        { key: "vapid_public", value: fresh.publicKey },
        { key: "vapid_private", value: fresh.privateKey },
      ])
      .onConflictDoNothing();
    vapid = await read();
  }
  if (!vapid) throw new Error("Could not load VAPID keys");
  return vapid;
}

function subject() {
  if (process.env.VAPID_SUBJECT) return process.env.VAPID_SUBJECT;
  try {
    return `mailto:admin@${new URL(process.env.BETTER_AUTH_URL ?? "http://localhost").hostname}`;
  } catch {
    return "mailto:admin@localhost";
  }
}

/** Sends a push to every device of the given users. Failures never throw. */
export async function sendPush(recipients: string[], payload: PushPayload) {
  if (recipients.length === 0) return;
  try {
    // Do not disturb and quiet hours: nothing is pushed. The activity feed still has it all.
    const now = new Date();
    const quiet = await db
      .select({
        userId: userPreferences.userId,
        availability: userPreferences.availability,
        availabilityUntil: userPreferences.availabilityUntil,
        quietStart: userPreferences.quietStart,
        quietEnd: userPreferences.quietEnd,
        timeZone: userPreferences.timeZone,
      })
      .from(userPreferences)
      .where(inArray(userPreferences.userId, recipients));
    const held = new Set(quiet.filter((p) => shouldHoldPush(p, now)).map((p) => p.userId));
    const userIds = recipients.filter((id) => !held.has(id));
    if (userIds.length === 0) return;
    const keys = await getVapidKeys();
    const subs = await db.select().from(pushSubscriptions).where(inArray(pushSubscriptions.userId, userIds));
    const body = JSON.stringify(payload);
    await Promise.all(
      subs.map(async (s) => {
        try {
          await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, {
            vapidDetails: { subject: subject(), ...keys },
            TTL: 60 * 60,
          });
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            // The browser revoked this subscription.
            await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, s.endpoint));
          } else {
            console.error("push failed", status ?? err);
          }
        }
      }),
    );
  } catch (err) {
    console.error("push error", err);
  }
}
