# Huddle

Teams-style chat and video meetings. npm workspaces monorepo.

- `apps/web`: Next.js app (UI, API routes, LiveKit token endpoint)
- `apps/realtime`: Node WebSocket gateway (`ws`) for chat, reactions, typing, notifications
- `packages/shared`: event types and the WebSocket ticket helper shared by web and realtime
- `packages/db`: Drizzle schema and migrations (Postgres)
- `deploy/`: Dockerfile, production Compose stack (see `deploy/README.md`), dev Compose file

## Screenshots

Taken in a headless browser with no camera or microphone, so the call shows placeholder tiles and the pre-join screen explains that no devices were found.

**Channel chat with an image, reactions, a mention and the thread panel. The sidebar shows unread badges.**

![Channel chat with an image, reactions, a mention and the thread panel. The sidebar shows unread badges.](docs/screenshots/02-chat-thread.png)

**Direct message.**

![Direct message.](docs/screenshots/03-direct-message.png)

**Activity feed: invites, replies, mentions and reactions.**

![Activity feed: invites, replies, mentions and reactions.](docs/screenshots/05-activity.png)

**Calendar month view and upcoming meetings.**

![Calendar month view and upcoming meetings.](docs/screenshots/07-calendar.png)

**Scheduling a meeting.**

![Scheduling a meeting.](docs/screenshots/04-schedule-meeting.png)

**Meeting details with attendee responses.**

![Meeting details with attendee responses.](docs/screenshots/06-meeting-detail.png)

**Pre-join screen for a call.**

![Pre-join screen for a call.](docs/screenshots/08-prejoin.png)

**Video call with in-call chat.**

![Video call with in-call chat.](docs/screenshots/09-video-call.png)

**Private channel with its member list.**

![Private channel with its member list.](docs/screenshots/10-private-channel.png)

**Host controls during a call (test video from a fake camera).**

![Host controls during a call (test video from a fake camera).](docs/screenshots/11-host-controls.png)

**A weekly meeting with occurrence and series cancel options.**

![A weekly meeting with occurrence and series cancel options.](docs/screenshots/12-recurring-meeting.png)

**A group conversation.**

![A group conversation.](docs/screenshots/13-group-conversation.png)

**An archived, read-only channel.**

![An archived, read-only channel.](docs/screenshots/14-archived-channel.png)

**Profile pictures next to messages and in the sidebar.**

![Profile pictures next to messages and in the sidebar.](docs/screenshots/15-profile-picture.png)

**Sign in.**

![Sign in.](docs/screenshots/01-login.png)

## Develop

```sh
cp .env.example .env
docker compose -f deploy/docker-compose.dev.yml up -d   # Postgres + LiveKit (dev mode)
npm install
npm run db:migrate
npm run dev:realtime
npm run dev:web
```

## Notes

- One `.env` at the repo root is shared by the web app, realtime gateway and db package.
- `next build` needs `DATABASE_URL` set because routes import the database module.
- Auth: Better Auth (email and password). Teams are joined through the invite link shown to owners and admins (`/join/<code>`).
- Chat: messages are written to Postgres by server actions, then pushed to the gateway (`/publish`). Browsers open `/ws` with a 60-second signed ticket from `/api/realtime/ticket`; every subscription is checked against team/channel membership. On reconnect the client refetches recent messages to fill gaps.
- Meetings: "Start meeting" in a channel creates a LiveKit room, posts a join link in the channel, and opens `/m/<id>`. The server mints a 1-hour LiveKit token only for members who can access the meeting's channel. In-call chat uses LiveKit data channels and is not stored. Run LiveKit locally with `livekit-server --dev` (or the dev compose file).
- Channels: public (all team members), private (members only, any member can add team members) and one-to-one DMs. Access is checked in `canAccessChannel` for pages, server actions and WebSocket subscriptions. When a user is added to a channel or a DM is started, the server sends `channels.changed` on `user:<id>` and the sidebar refreshes.
- Notifications: unread badges per channel/DM come from `channel_members.last_read_at` (opening a channel marks it read). The server fans each new message out on `user:<id>` topics (`message.notify`), stores mentions, thread replies and reactions in `notifications` (shown at `/t/<slug>/activity`), and sends web push for DMs, mentions and replies. VAPID keys are generated on first use and stored in the `app_settings` table. Mentions are `@Full Name` with composer autocomplete.
- Files: the 📎 button (or drag and drop) uploads up to 10 files per message, streamed to `uploads/` under the web app's working directory (a Docker volume in production). Limit: `MAX_UPLOAD_MB` (default 25). Files are served from `/api/files/<id>` only to people who can access the channel. Only PNG/JPEG/GIF/WebP whose bytes match are shown inline; all else is an attachment with `nosniff` and a sandbox CSP. Unattached uploads older than a day are removed on the uploader's next upload.
- Calendar: `/t/<slug>/calendar` shows a month grid and upcoming list of scheduled meetings you organize or were invited to. Organizers schedule, edit and cancel; invitees answer Accept / Maybe / Decline (answers reset when the time changes). Invites, updates and cancellations go to the activity feed and web push. Each meeting has an `.ics` download. Scheduled meetings are invite-only: the join page and LiveKit token are refused to anyone not invited. A loop started from `instrumentation.ts` checks every 30 seconds and sends a "starts soon" reminder 10 minutes ahead; claiming is atomic in Postgres, so several app instances do not send duplicates.
- Email (SMTP, `SMTP_*` and `MAIL_FROM`): "Forgot password?" sends a one-hour, single-use reset link and signs the account out everywhere after the reset. Team owners and admins can invite by email; each invite is a single-use link valid for 7 days (only a hash of the token is stored). Meeting invitations, changes and cancellations are emailed one recipient at a time with an `.ics` attachment. Without `SMTP_HOST`, development prints emails to the server log.
- Messages: authors can edit (shown as "edited") and delete their messages; team owners and admins can delete any message. Deleting removes the text, files, reactions and notifications that quote it. A deleted thread root with replies stays as "This message was deleted." until its last reply is gone.
- Recurring meetings: daily, weekdays, weekly, every 2 weeks or monthly (start on day 1–28), with an optional end date. Occurrences are calculated in the organizer's time zone, so a 10:00 meeting stays at 10:00 across daylight-saving changes. Edits apply to the series; the organizer can cancel one occurrence or the whole series. Answers apply to the whole series. Each occurrence gets its own reminder, and the `.ics` uses `RRULE`/`EXDATE`.
- Host controls: the organizer and team owners/admins are hosts. In a call they can mute someone's microphone (that person can unmute themselves), remove someone (they can rejoin), mute everyone, and end the meeting for everyone. Ending an instant meeting closes it for good; a scheduled meeting can be joined again later. Hosts are checked on the server; LiveKit's admin API is reached at `LIVEKIT_API_URL`.
- Channel management: "New conversation" starts a one-to-one DM or a group conversation (up to 9 people); the same set of people always reuses the same conversation, and group members can leave. The channel creator and team owners/admins can remove people from private channels and archive or unarchive channels. Archived channels are read-only (no messages, reactions, edits, uploads or meetings) and are listed under "Archived"; the team's last open public channel can't be archived. Leaving or being removed takes effect on open connections immediately: the web server tells the realtime gateway (`/revoke`) to drop that person's subscriptions, and leaving a team also clears their private-channel memberships.
- Profile (`/profile`, from your name in the sidebar): change your display name; upload a profile picture (PNG/JPEG/GIF/WebP up to 2 MB, checked by content) shown next to messages and in the sidebar, visible only to people who share a team with you; change your email (a confirmation link goes to the new address and the email changes when it's opened; needs SMTP); change your password (current password required, option to sign out other devices).
- Two-factor authentication: authenticator-app codes (TOTP) set up with a QR code, plus 10 single-use backup codes. A code must be confirmed before it turns on; turning it off or making new backup codes needs the password. Sign-in then asks for a code, with an option to trust the device for 30 days. Better Auth limits two-factor requests to 3 per 10 seconds and locks two-factor sign-in after 10 wrong codes.
