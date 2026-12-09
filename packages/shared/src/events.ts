/** Wire types shared by the web app and the realtime gateway. */
import type { Availability } from "./presence";

/** emoji -> ids of users who reacted with it */
export type ReactionSummary = Record<string, string[]>;

export interface FileDTO {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  /** Photos: pixel size when known. */
  width?: number | null;
  height?: number | null;
  /** Voice messages: length in milliseconds. */
  durationMs?: number | null;
}

export interface MessageDTO {
  id: string;
  channelId: string;
  authorId: string;
  authorName: string;
  /** Profile picture URL, or null to show initials. */
  authorImage: string | null;
  body: string;
  createdAt: string;
  threadRootId: string | null;
  /** Number of replies (only meaningful on thread roots). */
  replyCount: number;
  reactions: ReactionSummary;
  files: FileDTO[];
  /** Set when the body was changed after posting. */
  editedAt: string | null;
  /** A deleted message kept only as a placeholder because it still has thread replies. */
  deleted: boolean;
  /** Set when the message is pinned to its channel. `byName` is null if that account was deleted. */
  pin: { byName: string | null; at: string } | null;
  /** "buzz": a Buzz, shown as "BUZZ!!!" and not editable. "poll": see `poll`. */
  kind: "text" | "buzz" | "poll";
  /** A quoted message (reply with quote). `deleted` when the original is gone. */
  quote: { id: string; authorName: string; preview: string; deleted: boolean } | null;
  /** A forwarded copy: who wrote the original. */
  forwardedFromName: string | null;
  /** Preview card for the first link, once it has been fetched. */
  linkPreview: LinkPreviewDTO | null;
  /** Polls: options with who voted for each. */
  poll: PollDTO | null;
}

export interface LinkPreviewDTO {
  url: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  siteName: string | null;
}

export interface PollDTO {
  options: { id: string; text: string; voters: string[] }[];
  multiple: boolean;
  closed: boolean;
}

/** A person's status message, availability and out of office, as shown to their teams. */
export interface PersonStatus {
  emoji: string | null;
  text: string | null;
  /** When the status message clears itself (ISO), or null to keep it. */
  expiresAt: string | null;
  /** Show the status message to people who open a chat with this person. */
  showWhenMessaged: boolean;
  /** The availability they chose; null means automatic (Available, or Away when idle). */
  availability: Availability | null;
  /** When the chosen availability resets to automatic (ISO), or null to keep it. */
  availabilityUntil: string | null;
  /** Out of office, when turned on. `start`/`end` (ISO) limit it to a time period. */
  outOfOffice: { message: string; start: string | null; end: string | null } | null;
}

export type ChannelEvent =
  | { type: "message.created"; message: MessageDTO; rootReplyCount?: number }
  | { type: "reaction.updated"; messageId: string; reactions: ReactionSummary }
  /** A message was edited, or deleted but kept as a placeholder (`message.deleted === true`). */
  | { type: "message.updated"; message: MessageDTO }
  /** A message was removed. `rootReplyCount` is the root's new count when a reply was removed. */
  | { type: "message.deleted"; messageId: string; threadRootId: string | null; rootReplyCount?: number }
  | { type: "typing"; userId: string; userName: string; threadRootId?: string | null }
  /** Sent on `channel:<id>` for one-to-one DMs: someone read the conversation up to `at`. */
  | { type: "message.read"; userId: string; at: string }
  /** Sent on `user:<id>`: the user's channel list changed (added to a channel, new DM). */
  | { type: "channels.changed" }
  /** Sent on `user:<id>`: a message was posted in a channel the user can see. */
  | {
      type: "message.notify";
      channelId: string;
      authorId: string;
      authorName: string;
      preview: string;
      mention: boolean;
      /** A Buzz this person should feel (shake and sound). Not sent when they muted the conversation or are on Do not disturb. */
      buzz?: boolean;
      /** Where it happened, e.g. "#general" or "a direct message". */
      where?: string;
    }
  /** Sent on `user:<id>`: the activity feed changed; `unread` is the new unread count. */
  | { type: "notification.created"; unread: number }
  /** Sent on `presence:<teamId>` right after subscribing: who in the team is online now, and who of them is idle. */
  | { type: "presence.snapshot"; online: string[]; idle: string[] }
  /** Sent on `presence:<teamId>`: someone came online, went offline, or became idle or active again. */
  | { type: "presence.changed"; userId: string; online: boolean; idle?: boolean }
  /** Sent on `presence:<teamId>`: someone changed their status message, availability or out of office. */
  | { type: "status.changed"; userId: string; status: PersonStatus }
  /** Sent on `user:<id>`: the user saved or unsaved a message (keeps their other tabs in sync). */
  | { type: "saved.changed"; messageId: string; saved: boolean };

/** Messages sent from the browser to the gateway. */
export type ClientMessage =
  | { type: "subscribe"; topic: string }
  | { type: "unsubscribe"; topic: string }
  | { type: "typing"; topic: string; threadRootId?: string | null }
  /** This tab has had no activity for a while (or has again). Someone is idle when all their tabs are. */
  | { type: "idle"; idle: boolean };

/** Frames the gateway sends to the browser. */
export interface ServerFrame {
  topic: string;
  event: ChannelEvent;
}

export const channelTopic = (channelId: string) => `channel:${channelId}`;
export const userTopic = (userId: string) => `user:${userId}`;
export const presenceTopic = (teamId: string) => `presence:${teamId}`;

/** The quick reactions shown first; the full list is in `@huddle/shared/emoji`. */
export const REACTION_EMOJIS = ["👍", "❤️", "😂", "🎉", "👀", "🙏"] as const;
export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_STATUS_LENGTH = 100;
export const BUZZ_TEXT = "BUZZ!!!";
export const MAX_POLL_OPTIONS = 10;
export const MAX_POLL_OPTION_LENGTH = 100;
/** Seconds before the same person can buzz the same conversation again. */
export const BUZZ_COOLDOWN_SECONDS = 30;
export const MAX_ATTACHMENTS = 10;
export const MAX_PINS_PER_CHANNEL = 50;
export const MAX_SAVED_PER_USER = 500;
/** Image types shown inline. Everything else downloads as an attachment. */
export const INLINE_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
/** Audio types that play in the page (voice messages and audio files). */
export const INLINE_AUDIO_TYPES = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg"] as const;
/** Longest voice message. */
export const MAX_VOICE_SECONDS = 300;
