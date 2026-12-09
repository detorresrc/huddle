import { relations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/** Postgres full-text search vector. */
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/* -------------------------------------------------------------------------- */
/* Auth tables (shape expected by Better Auth's drizzle adapter)              */
/* -------------------------------------------------------------------------- */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  /** Managed by Better Auth's two-factor plugin. */
  twoFactorEnabled: boolean("two_factor_enabled").default(false),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Authenticator-app secret and backup codes (both encrypted by Better Auth). */
export const twoFactor = pgTable(
  "two_factor",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** False until the user confirms a code from their app. */
    verified: boolean("verified").default(true),
    failedVerificationCount: integer("failed_verification_count").default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
  },
  (t) => [index("two_factor_user_idx").on(t.userId), index("two_factor_secret_idx").on(t.secret)],
);

/** A user's profile picture, stored like uploads under a random key. */
export const userAvatars = pgTable("user_avatars", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  storageKey: text("storage_key").notNull(),
  mimeType: text("mime_type").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* -------------------------------------------------------------------------- */
/* Teams and channels                                                         */
/* -------------------------------------------------------------------------- */

export const teamRole = pgEnum("team_role", ["owner", "admin", "member"]);

export const teams = pgTable("teams", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  /** Secret code used in invite links: /join/<inviteCode>. */
  inviteCode: text("invite_code").notNull().unique(),
  createdBy: text("created_by")
    .notNull()
    .references(() => user.id),
  createdAt: createdAt(),
});

export const teamMembers = pgTable(
  "team_members",
  {
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: teamRole("role").notNull().default("member"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.userId] }), index("team_members_user_idx").on(t.userId)],
);

/** An emailed, single-use invitation to join a team. Only a hash of the token is stored. */
export const teamInvitations = pgTable(
  "team_invitations",
  {
    id: id(),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: text("invited_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedBy: text("accepted_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("team_invitations_team_idx").on(t.teamId)],
);

export const channelType = pgEnum("channel_type", ["public", "private", "dm"]);

/** A channel also holds DMs (type = "dm"). DMs live inside a team. */
export const channels = pgTable(
  "channels",
  {
    id: id(),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    topic: text("topic"),
    type: channelType("type").notNull().default("public"),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    /** Archived channels stay readable but accept no new messages. */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    // Names are unique per team for non-DM channels. DM names are generated ids.
    uniqueIndex("channels_team_name_idx").on(t.teamId, t.name),
  ],
);

export const channelMembers = pgTable(
  "channel_members",
  {
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull().defaultNow(),
    muted: boolean("muted").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.channelId, t.userId] }), index("channel_members_user_idx").on(t.userId)],
);

/* -------------------------------------------------------------------------- */
/* Messages, threads, reactions, files                                        */
/* -------------------------------------------------------------------------- */

export const messages = pgTable(
  "messages",
  {
    id: id(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => user.id),
    body: text("body").notNull(),
    /** Set on replies. Points at the root message of the thread (one level deep). */
    threadRootId: uuid("thread_root_id"),
    /** Set when the message was posted inside a meeting's chat. */
    meetingId: uuid("meeting_id"),
    /** "text" for ordinary messages; "buzz" for a Buzz (shakes everyone's screen); "poll" for a poll. */
    kind: text("kind").$type<"text" | "buzz" | "poll">().notNull().default("text"),
    /** A reply that quotes another message in the same channel. */
    quotedMessageId: uuid("quoted_message_id"),
    /** Set on a forwarded copy: who wrote the original. The original itself may be in a channel the reader can't see. */
    forwardedFromName: text("forwarded_from_name"),
    /** The first link in the message, for its preview card. */
    previewUrl: text("preview_url"),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: createdAt(),
    /**
     * Search words, kept up to date by Postgres. The "simple" configuration lowercases words
     * without English-only stemming, so search works the same for any language.
     */
    search: tsvector("search").generatedAlwaysAs(sql`to_tsvector('simple', body)`),
  },
  (t) => [
    index("messages_channel_created_idx").on(t.channelId, t.createdAt),
    index("messages_thread_idx").on(t.threadRootId, t.createdAt),
    index("messages_search_idx").using("gin", t.search),
  ],
);

/** Earlier versions of edited messages. Each row is the text a message had before one edit. */
export const messageEdits = pgTable(
  "message_edits",
  {
    id: id(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    /** The text before this edit. */
    body: text("body").notNull(),
    /** When it was replaced. */
    editedAt: timestamp("edited_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("message_edits_message_idx").on(t.messageId, t.editedAt)],
);

/** A poll: the question is the message body. Options keep their ids when votes come in. */
export const polls = pgTable("polls", {
  messageId: uuid("message_id")
    .primaryKey()
    .references(() => messages.id, { onDelete: "cascade" }),
  options: jsonb("options").$type<{ id: string; text: string }[]>().notNull(),
  multiple: boolean("multiple").notNull().default(false),
  closedAt: timestamp("closed_at", { withTimezone: true }),
});

export const pollVotes = pgTable(
  "poll_votes",
  {
    messageId: uuid("message_id")
      .notNull()
      .references(() => polls.messageId, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    optionId: text("option_id").notNull(),
    votedAt: timestamp("voted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.userId, t.optionId] })],
);

/** "Remind me about this message" for one person. */
export const reminders = pgTable(
  "reminders",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    remindAt: timestamp("remind_at", { withTimezone: true }).notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("reminders_user_idx").on(t.userId, t.remindAt),
    index("reminders_due_idx").on(t.remindAt).where(sql`sent_at is null`),
  ],
);

/** Fetched link previews, shared by every message with the same link. */
export const linkPreviews = pgTable("link_previews", {
  url: text("url").primaryKey(),
  /** False when the page couldn't be read or had nothing to show; it isn't tried again for a while. */
  ok: boolean("ok").notNull(),
  title: text("title"),
  description: text("description"),
  imageUrl: text("image_url"),
  siteName: text("site_name"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Messages pinned to their channel. Anyone who can post in the channel can pin and unpin. */
export const pinnedMessages = pgTable(
  "pinned_messages",
  {
    messageId: uuid("message_id")
      .primaryKey()
      .references(() => messages.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    pinnedBy: text("pinned_by").references(() => user.id, { onDelete: "set null" }),
    pinnedAt: timestamp("pinned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("pinned_messages_channel_idx").on(t.channelId, t.pinnedAt)],
);

/** Messages a person saved for later. Private to that person. */
export const savedMessages = pgTable(
  "saved_messages",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    savedAt: timestamp("saved_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.messageId] }), index("saved_messages_user_idx").on(t.userId, t.savedAt)],
);

export const reactions = pgTable(
  "reactions",
  {
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    emoji: text("emoji").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.userId, t.emoji] })],
);

export const files = pgTable(
  "files",
  {
    id: id(),
    /** Object key in storage (local disk path or S3/MinIO key). */
    storageKey: text("storage_key").notNull().unique(),
    name: text("name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    uploadedBy: text("uploaded_by")
      .notNull()
      .references(() => user.id),
    channelId: uuid("channel_id").references(() => channels.id, { onDelete: "cascade" }),
    /** Null until the upload is attached to a posted message. */
    messageId: uuid("message_id").references(() => messages.id, { onDelete: "cascade" }),
    /** Smaller WebP copy for photos (made on upload, or on first view for older ones). */
    thumbKey: text("thumb_key"),
    /** Pixel size of photos, so the page can reserve space before they load. */
    width: integer("width"),
    height: integer("height"),
    /** Length of voice messages, measured by the recorder. */
    durationMs: integer("duration_ms"),
    createdAt: createdAt(),
  },
  (t) => [index("files_message_idx").on(t.messageId), index("files_channel_idx").on(t.channelId)],
);

/* -------------------------------------------------------------------------- */
/* Meetings and calendar                                                      */
/* -------------------------------------------------------------------------- */

export const rsvpStatus = pgEnum("rsvp_status", ["pending", "accepted", "declined", "tentative"]);

export const meetingRecurrence = pgEnum("meeting_recurrence", ["daily", "weekdays", "weekly", "biweekly", "monthly"]);

export const meetings = pgTable(
  "meetings",
  {
    id: id(),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    /** Optional: meeting is tied to a channel (e.g. a channel huddle). */
    channelId: uuid("channel_id").references(() => channels.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description"),
    /** LiveKit room name. Defaults to the meeting id. */
    roomName: text("room_name").notNull().unique(),
    /** Null start/end means an instant meeting. */
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    /** Set once the "starting soon" reminder has gone out, so it is sent only once. */
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    /** Start of the occurrence the last reminder was for (recurring meetings remind once per occurrence). */
    reminderSentFor: timestamp("reminder_sent_for", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    /** Repeat rule. Null means the meeting happens once. */
    recurrence: meetingRecurrence("recurrence"),
    /** Last moment an occurrence may start (end of the chosen day in `timeZone`). Null repeats forever. */
    recurrenceUntil: timestamp("recurrence_until", { withTimezone: true }),
    /** Organizer's IANA time zone. Repeats keep the same local time across daylight-saving changes. */
    timeZone: text("time_zone").notNull().default("UTC"),
    /** Start times (ISO) of single occurrences that were cancelled. */
    skippedOccurrences: jsonb("skipped_occurrences").$type<string[]>().notNull().default([]),
    /** Set when a host ends an instant meeting for everyone; it can't be rejoined afterwards. */
    endedAt: timestamp("ended_at", { withTimezone: true }),
    /** Scheduled meetings only: people other than hosts wait until a host lets them in. */
    waitingRoom: boolean("waiting_room").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("meetings_team_starts_idx").on(t.teamId, t.startsAt)],
);

export const lobbyStatus = pgEnum("lobby_status", ["waiting", "admitted", "denied"]);

/**
 * Waiting-room state per meeting and person. An admission (or refusal) counts for 12 hours,
 * so someone who drops out can rejoin, but the next day's occurrence asks again.
 */
export const meetingLobby = pgTable(
  "meeting_lobby",
  {
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: lobbyStatus("status").notNull().default("waiting"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    /** Updated while the person's waiting screen is open; hosts only see people still waiting. */
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
  },
  (t) => [primaryKey({ columns: [t.meetingId, t.userId] })],
);

export const meetingAttendees = pgTable(
  "meeting_attendees",
  {
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: rsvpStatus("status").notNull().default("pending"),
  },
  (t) => [primaryKey({ columns: [t.meetingId, t.userId] })],
);

/* -------------------------------------------------------------------------- */
/* Notifications                                                              */
/* -------------------------------------------------------------------------- */

export const notificationType = pgEnum("notification_type", [
  "mention",
  "dm",
  "thread_reply",
  "reaction",
  "meeting_invite",
  "meeting_starting",
  "meeting_updated",
  "meeting_cancelled",
  "reminder",
]);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: notificationType("type").notNull(),
    /** Free-form JSON payload: ids and preview text for the UI. */
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    readAt: timestamp("read_at", { withTimezone: true }),
    /** Set once a mention has been included in a "you were mentioned" email (or was never due one). */
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("notifications_user_created_idx").on(t.userId, t.createdAt),
    // Mentions still waiting for an email check.
    index("notifications_mention_email_idx")
      .on(t.createdAt)
      .where(sql`type = 'mention' and emailed_at is null and read_at is null`),
  ],
);

/** Per-person settings that aren't part of the Better Auth user record. */
export const userPreferences = pgTable("user_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** Email about mentions still unread after a while. */
  emailMentions: boolean("email_mentions").notNull().default(true),
  /** Last "you were mentioned" email, for the once-an-hour limit. */
  lastMentionEmailAt: timestamp("last_mention_email_at", { withTimezone: true }),
  /** Status shown next to the person's name, e.g. "🌴 On holiday". Cleared at `statusExpiresAt`. */
  statusEmoji: text("status_emoji"),
  statusText: text("status_text"),
  statusExpiresAt: timestamp("status_expires_at", { withTimezone: true }),
  /** Show the status message to people who open a chat with this person. */
  statusShowWhenMessaged: boolean("status_show_when_messaged").notNull().default(false),
  /**
   * Chosen availability: 'busy', 'dnd' (no push notifications, mention emails wait), 'brb',
   * 'away' or 'offline' (appear offline). Null is automatic. Resets at `availabilityUntil`.
   */
  availability: text("availability", { enum: ["busy", "dnd", "brb", "away", "offline"] }),
  availabilityUntil: timestamp("availability_until", { withTimezone: true }),
  /** Out of office: shown instead of the availability, with a message, optionally only between start and end. */
  outOfOfficeEnabled: boolean("out_of_office_enabled").notNull().default(false),
  outOfOfficeMessage: text("out_of_office_message"),
  outOfOfficeStart: timestamp("out_of_office_start", { withTimezone: true }),
  outOfOfficeEnd: timestamp("out_of_office_end", { withTimezone: true }),
  /** Daily quiet hours (minutes after midnight in `timeZone`): no push notifications. Null when off. */
  quietStart: integer("quiet_start"),
  quietEnd: integer("quiet_end"),
  timeZone: text("time_zone"),
});

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("push_subscriptions_user_idx").on(t.userId)],
);

/** Small key/value store for server-generated settings (e.g. VAPID keys for web push). */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/* -------------------------------------------------------------------------- */
/* Relations                                                                  */
/* -------------------------------------------------------------------------- */

export const teamsRelations = relations(teams, ({ many }) => ({
  members: many(teamMembers),
  channels: many(channels),
  meetings: many(meetings),
}));

export const teamMembersRelations = relations(teamMembers, ({ one }) => ({
  team: one(teams, { fields: [teamMembers.teamId], references: [teams.id] }),
  user: one(user, { fields: [teamMembers.userId], references: [user.id] }),
}));

export const channelsRelations = relations(channels, ({ one, many }) => ({
  team: one(teams, { fields: [channels.teamId], references: [teams.id] }),
  members: many(channelMembers),
  messages: many(messages),
}));

export const channelMembersRelations = relations(channelMembers, ({ one }) => ({
  channel: one(channels, { fields: [channelMembers.channelId], references: [channels.id] }),
  user: one(user, { fields: [channelMembers.userId], references: [user.id] }),
}));

export const messagesRelations = relations(messages, ({ one, many }) => ({
  channel: one(channels, { fields: [messages.channelId], references: [channels.id] }),
  author: one(user, { fields: [messages.authorId], references: [user.id] }),
  reactions: many(reactions),
  files: many(files),
}));

export const reactionsRelations = relations(reactions, ({ one }) => ({
  message: one(messages, { fields: [reactions.messageId], references: [messages.id] }),
  user: one(user, { fields: [reactions.userId], references: [user.id] }),
}));

export const filesRelations = relations(files, ({ one }) => ({
  message: one(messages, { fields: [files.messageId], references: [messages.id] }),
  uploader: one(user, { fields: [files.uploadedBy], references: [user.id] }),
}));

export const meetingsRelations = relations(meetings, ({ one, many }) => ({
  team: one(teams, { fields: [meetings.teamId], references: [teams.id] }),
  attendees: many(meetingAttendees),
}));

export const meetingAttendeesRelations = relations(meetingAttendees, ({ one }) => ({
  meeting: one(meetings, { fields: [meetingAttendees.meetingId], references: [meetings.id] }),
  user: one(user, { fields: [meetingAttendees.userId], references: [user.id] }),
}));

export type User = typeof user.$inferSelect;
export type Team = typeof teams.$inferSelect;
export type Channel = typeof channels.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Meeting = typeof meetings.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
