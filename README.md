# Huddle

Teams-style chat and video meetings. npm workspaces monorepo.

- `apps/web`: Next.js app (UI, API routes, LiveKit token endpoint)
- `apps/realtime`: Node WebSocket gateway (`ws`) for chat, reactions, typing, notifications
- `packages/shared`: event types and the WebSocket ticket helper shared by web and realtime
- `packages/db`: Drizzle schema and migrations (Postgres)
- `deploy/`: Dockerfile, production Compose stack and `deploy.sh` (see `deploy/README.md`), dev Compose file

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

**Formatted messages, a channel topic, and green dots for people who are online.**

![Formatted messages, a channel topic, and green dots for people who are online.](docs/screenshots/16-formatting-online-status.png)

**Search across channels, with matching words highlighted.**

![Search across channels, with matching words highlighted.](docs/screenshots/17-search.png)

**Channel settings: rename, topic, archive.**

![Channel settings: rename, topic, archive.](docs/screenshots/18-channel-settings.png)

**Pinned messages, listed from the pin button in the channel header.**

![Pinned messages, listed from the pin button in the channel header.](docs/screenshots/19-pinned-messages.png)

**Saved messages, private to you.**

![Saved messages, private to you.](docs/screenshots/20-saved-messages.png)

**Your teams.**

![Your teams.](docs/screenshots/21-teams.png)

**Profile and settings.**

![Profile and settings.](docs/screenshots/22-profile.png)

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

## Test

```sh
npm run lint
npm run typecheck
npm test                      # unit tests (Vitest): formatting, search, recurrence, tickets

# Browser tests (Playwright) against a production build and a separate, migrated database:
createdb huddle_e2e           # or any empty Postgres database
DATABASE_URL=postgres://huddle:huddle@localhost:5432/huddle_e2e npm run db:migrate
BETTER_AUTH_SECRET=x BETTER_AUTH_URL=http://localhost:3100 npm run build -w @huddle/web
npx playwright install chromium
E2E_DATABASE_URL=postgres://huddle:huddle@localhost:5432/huddle_e2e npm run test:e2e

# Also run the call tests (waiting room, a call on a phone) against a real LiveKit server:
LIVEKIT_SERVER_BIN=/path/to/livekit-server E2E_DATABASE_URL=… npm run test:e2e
```

The browser tests start their own web server (port 3100), realtime gateway (port 4101) and a local mail catcher (`e2e/smtp-sink.mjs`, ports 2598–2599), sign up fresh users on each run, and cover formatting, channel settings, search (including private-channel access), online status, pins, saved messages, mention emails, the waiting room, a call on a phone (Chromium's fake camera and microphone) and the phone layout. CI downloads LiveKit for the call tests; without `LIVEKIT_SERVER_BIN` they are skipped. The mention-email test waits about a minute and a half.

GitHub Actions (`.github/workflows/ci.yml`) runs on every pull request and push to `main`: lint, type checks and unit tests, a build with no database (like the Docker build), the browser tests against Postgres 17, and a build of the three Docker images. When CI passes on `main`, `.github/workflows/deploy.yml` deploys it to the server over SSH (setup in `deploy/README.md`, "Automatic deploys").

## Notes

- One `.env` at the repo root is shared by the web app, realtime gateway and db package.
- `next build` runs without a database or `.env`: no module touches the database at import time.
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
- Waiting room: scheduled meetings can have one (a checkbox when scheduling or editing). Hosts (the organizer and team owners/admins) join directly; invitees see "Waiting for a host to let you in…" and hosts in the call get a panel to Admit, Deny or Admit everyone. The token endpoint is the gate: it answers `202 waiting` or `403 denied` until a host admits the person, so the page can't skip it. A decision lasts 12 hours (dropping out and back in is instant; the next day's occurrence asks again), and a host removing someone takes their admission back. Waiting pages check in every 3 seconds; people who close the page drop off the host's list.
- Sign-ups: invite-only by default. A new account needs a team invite link or email invitation; `SIGNUP_ALLOWED_DOMAINS` and `ADMIN_EMAILS` can always register, and the first account on a new server is always allowed. The check runs in a Better Auth hook on `/sign-up/email`: the form sends the invite page it came from, and the server looks the invite up, so the API can't be used to skip it. `SIGNUP_MODE=open` allows anyone; `TEAM_CREATION=admins` limits who creates teams.
- Members (`/t/<slug>/members`): everyone sees the team's people with their role and status. Owners and admins see email addresses, the invite link (with **Reset invite link**, which stops the old one working), email invitations and pending ones (cancellable), can rename the team, and can remove members. Only the owner changes roles (member/admin), removes admins, hands over ownership (becoming an admin) and deletes the team after typing its name. Removing someone ends their access at once: memberships, private channels, meeting invites, live connections and running calls; their messages stay. Deleting a team removes its channels, messages, meetings and uploaded files. Owners can't leave until they hand over ownership.
- Rate limits: per person, in the web server's memory (one web container): 20 messages per 10 seconds, 30 edits or deletes a minute, 60 reactions/pins/saves a minute, 40 uploads per 10 minutes, 50 emailed invitations an hour, 10 new teams or channels an hour, 30 searches a minute, 30 realtime connections a minute. A refused action says how long to wait and keeps your text. The realtime gateway drops more than 60 messages per 10 seconds from one connection. Sign-in and sign-up (3 per 10 seconds) and password reset requests (3 a minute) are limited by Better Auth per IP address. `RATE_LIMIT_SCALE` multiplies the limits.
- Channel management: "New conversation" starts a one-to-one DM or a group conversation (up to 9 people); the same set of people always reuses the same conversation, and group members can leave. The channel creator and team owners/admins can remove people from private channels and archive or unarchive channels. Archived channels are read-only (no messages, reactions, edits, uploads or meetings) and are listed under "Archived"; the team's last open public channel can't be archived. Leaving or being removed takes effect on open connections immediately: the web server tells the realtime gateway (`/revoke`) to drop that person's subscriptions, and leaving a team also clears their private-channel memberships.
- Profile (`/profile`, from your name in the sidebar): change your display name; upload a profile picture (PNG/JPEG/GIF/WebP up to 2 MB, checked by content) shown next to messages and in the sidebar, visible only to people who share a team with you; change your email (a confirmation link goes to the new address and the email changes when it's opened; needs SMTP); change your password (current password required, option to sign out other devices).
- Formatting: messages support **bold**, _italic_ (or *italic*), ~~strikethrough~~, `code`, fenced code blocks, `>` quotes, and `-` / `1.` lists. Parsing is done by a small parser in `lib/format.ts` that produces a tree rendered by React, so no HTML from messages reaches the page. `snake_case` and `2*3` stay as typed. Notifications show the text without formatting marks.
- Search: the sidebar search box (and `/t/<slug>/search`) finds messages containing every word typed, as word prefixes ("deplo" finds "deploy"), plus messages whose attached file names contain the words. Results come only from channels the person can read, newest first (50 at most), optionally limited to one channel. It uses a generated `tsvector` column with the `simple` configuration (no English-only stemming) and a GIN index. Opening a result shows the channel around that message (`?m=<id>`), highlighted; a reply opens in its thread. When newer messages aren't loaded yet, the list offers "Load newer messages" and "Jump to latest" instead of showing a gap.
- Presence, like Teams: an icon shows each person as Available, Away, Busy, Do not disturb, Be right back, Offline or Out of office, on message avatars, direct messages in the sidebar, the DM header, member lists, @mention suggestions and "New conversation". The realtime gateway counts a person as online while any of their tabs is connected (with a 5-second grace period so reloads don't flicker), and as Away once every tab has had no pointer or keyboard activity for 5 minutes. Changes go out on `presence:<teamId>`, only to members of that team.
- Unread messages: opening a channel starts at the first message you haven't read, under a red "New messages" line. When it's above the screen or more than a page back, a banner shows how many are new with "Jump to first unread".
- Edit history: "(edited)" opens every earlier version of a message, for anyone who can read the channel. Deleting a message deletes its history too. Messages edited before this was added show only their current text.
- Muting: the bell in a channel or DM header mutes it for you. Muted conversations show no unread count and no push for ordinary messages; mentions and replies to you still notify.
- Drafts: unsent text stays in the box per channel and per thread, in this browser only (localStorage, keyed by user). Signing out removes drafts.
- Emoji: react with any of about 90 emoji (searchable picker from the reaction button's "+"), and insert emoji from the composer's smiley button. The server only accepts emoji from the list in `packages/shared/src/emoji.ts`.
- Status menu (bottom of the sidebar):
  - **Availability:** Available (automatic), Busy, Do not disturb, Be right back, Appear away or Appear offline, reset after 30 minutes to "this week" or never. Do not disturb stops push notifications and holds mention emails. Appear offline is enforced by the realtime gateway, so your real online state never reaches other browsers.
  - **Status message:** an emoji and text (with presets and "clear after"), shown next to your name in messages, DMs and member lists, live. With "Show when people message me", it also shows above the message box in DMs with you.
  - **Out of office:** a message, on until turned off or only between two times. Teammates see the purple Out of office icon, your message above the message box in DMs with you, and a note when they @mention you. It doesn't post automatic replies.
  - Daily quiet hours (profile) stop push notifications between two times in your time zone.
- Install as an app: Huddle has a web app manifest, icons and a service worker, so Chrome/Edge (Android, desktop) offer **Install app** and iPhone/iPad users get **Add to Home Screen** instructions in the sidebar. Installed, it opens full screen; on iPhone this is what makes push notifications work. With no connection, an offline page shows instead of a browser error. Nothing private is cached.
- Photos: uploads get an upright WebP thumbnail (max 800 px, made with `sharp`, without location or camera data) used in the chat; older photos get one on first view. Tapping a photo opens a full-screen viewer (swipe or arrow keys, download). Each conversation has a **Photos & files** page (the picture button in the header) with a photo grid and a list of files and audio. If `sharp` can't load, photos are shown full size.
- Voice messages: the microphone button records (Opus/WebM, or MP4/AAC on Safari), up to 5 minutes, and sends on **Send**. Audio plays inline with a player; downloads support byte ranges, which Safari needs. Audio types are trusted only when the file's bytes match.
- Polls: the chart button in the composer posts a poll (2 to 10 options, one choice or several). Tap an option to vote, tap again to take it back; results show once you've voted or the poll is closed, and update live. The person who asked, or a team owner/admin, can close it. Polls can't be edited or forwarded.
- Quote reply and forward: the "⋯" button on a message has **Quote reply** (your reply shows the original above it; tapping it jumps there), **Forward** (posts a copy, with an optional comment, to another channel or DM in the same team; photos and files are copied, so deleting the original doesn't remove them) and **Remind me**.
- Reminders: **Remind me** offers 20 minutes, 1 hour, 3 hours, tomorrow 9:00, next Monday 9:00 or a chosen time. When it's due you get an Activity item and a push notification linking to the message. Upcoming reminders are listed on the Saved page, where they can be cancelled. Up to 100 at a time.
- Link previews: the first http(s) link in a message gets a card with the page's title, description and image, fetched by the server and cached for 7 days. The fetch refuses private and internal addresses (checked at connect time, and again after each of up to 3 redirects), times out after 5 seconds and reads at most 512 KB. Preview images load straight from the linked site with no referrer.
- Read receipts: in one-to-one DMs, "Seen" appears under your latest message once the other person has read it. Channels and group DMs don't show it.
- Buzz: the 📳 BUZZ button in the composer (or typing `/buzz`) shakes the screen of everyone in the conversation and plays a short synthesised buzz, like Yahoo Messenger. It's stored as a "BUZZ!!!" message (`messages.kind = 'buzz'`, not editable). People looking at another conversation get a pop-up with a link; people with the tab closed get a push notification. Muted conversations and do not disturb record the buzz without the shake, sound or push; people who prefer reduced motion see a flash instead of a shake. One buzz per person per conversation every 30 seconds.
- Pinned messages: the pin button on a message pins it to the channel for everyone (anyone who can post there; up to 50 per channel). Pinned messages show "Pinned by …", and the pin button in the channel header lists them; opening one jumps to the message.
- Saved messages: the bookmark button saves a message for yourself only (up to 500). "Saved" in the sidebar lists them for the team, leaving out deleted messages and channels you can no longer read.
- Monitoring: `/api/health` reports the database, realtime gateway and LiveKit (200 or 503). The `apps/monitor` container checks them every minute, plus free disk space and bursts of server errors, and emails `ALERT_EMAIL` when something goes down or recovers (`npm run dev:monitor` locally). Server errors are logged as JSON lines through Next.js `onRequestError`; with the internal secret, the health check also returns recent error counts.
- Mention emails: when someone mentions you and you haven't read it 15 minutes later (you haven't opened the channel or the activity feed), you get an email with links straight to the messages. At most one email an hour; mentions in between are collected into the next one. Turn it off under Email notifications in your profile. Needs SMTP. The check runs in the same 30-second loop as meeting reminders and claims work atomically in Postgres. `MENTION_EMAIL_DELAY_MINUTES` and `MENTION_EMAIL_INTERVAL_MINUTES` change the 15 and 60 minutes.
- Channel settings: the gear button in a channel header (for the channel creator and team owners/admins) renames the channel, sets its topic (shown under the name, with inline formatting), and archives or unarchives it. Names stay unique in the team.
- Two-factor authentication: authenticator-app codes (TOTP) set up with a QR code, plus 10 single-use backup codes. A code must be confirmed before it turns on; turning it off or making new backup codes needs the password. Sign-in then asks for a code, with an option to trust the device for 30 days. Better Auth limits two-factor requests to 3 per 10 seconds and locks two-factor sign-in after 10 wrong codes.
