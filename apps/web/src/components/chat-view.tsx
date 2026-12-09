"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { channelTopic, userTopic, type ChannelEvent, type MessageDTO } from "@huddle/shared/events";
import {
  deleteMessage,
  editMessage,
  loadLatestMessages,
  loadNewerMessages,
  loadOlderMessages,
  loadThread,
  sendBuzz,
  sendMessage,
  setChannelMuted,
  togglePin,
  toggleReaction,
  toggleSaved,
} from "@/app/chat-actions";
import { startMeeting } from "@/app/meeting-actions";
import { ForwardDialog, PollDialog, RemindDialog } from "./chat-dialogs";
import { Composer } from "./composer";
import { FormattedInline } from "./formatted-body";
import { draftKey } from "@/lib/drafts";
import { BellIcon, BellOffIcon, CloseIcon, VideoIcon } from "./icons";
import { MessageItem } from "./message-item";
import { PinnedMessages } from "./pinned-messages";
import { useRealtime } from "./realtime-provider";
import { ThreadPanel } from "./thread-panel";
import { DmStatusNote } from "./status-notes";

const TYPING_TTL_MS = 4000;

function mergeById(existing: MessageDTO[], incoming: MessageDTO[]) {
  const map = new Map(existing.map((m) => [m.id, m]));
  for (const m of incoming) map.set(m.id, m);
  return [...map.values()].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
}

type Typing = { name: string; threadRootId: string | null; until: number };

export function ChatView({
  channelId,
  channelLabel,
  topic,
  composerPlaceholder,
  headerExtra,
  mentionCandidates,
  canModerate = false,
  readOnly = false,
  currentUser,
  initialMessages,
  initialHasMore,
  initialHasNewer = false,
  highlightId,
  initialThreadRootId,
  initialSavedIds = [],
  unread = null,
  initialMuted = false,
  initialPartnerReadAt,
  dmPartner,
}: {
  channelId: string;
  /** Heading content, e.g. a channel icon and name, or a person's name. */
  channelLabel: React.ReactNode;
  /** Channel topic shown under the name. */
  topic?: string | null;
  composerPlaceholder: string;
  headerExtra?: React.ReactNode;
  mentionCandidates: { id: string; name: string }[];
  /** Team owners and admins may delete anyone's messages. */
  canModerate?: boolean;
  /** Archived channels can be read but not written to. */
  readOnly?: boolean;
  currentUser: { id: string; name: string };
  initialMessages: MessageDTO[];
  initialHasMore: boolean;
  /** True when the view opened on older messages (from search) and newer ones aren't loaded yet. */
  initialHasNewer?: boolean;
  /** Message to scroll to and highlight, e.g. a search result. */
  highlightId?: string;
  /** Thread to open on load, when the highlighted message is a reply. */
  initialThreadRootId?: string | null;
  /** Messages in this channel the current user saved. */
  initialSavedIds?: string[];
  /** The first message the person hasn't read yet, when the page was opened. */
  unread?: { firstId: string; count: number } | null;
  initialMuted?: boolean;
  /**
   * One-to-one DMs only: when the other person last read the conversation, for "Seen".
   * Leave undefined in channels and group DMs.
   */
  initialPartnerReadAt?: string | null;
  /** One-to-one DMs: the other person, for their out of office or status message above the message box. */
  dmPartner?: { id: string; name: string };
}) {
  const pathname = usePathname();
  const { subscribe, send, status, connectionId } = useRealtime();
  const [messages, setMessages] = useState(initialMessages);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasNewer, setHasNewer] = useState(initialHasNewer);
  const [loadingNewer, setLoadingNewer] = useState(false);
  const [thread, setThread] = useState<{ root: MessageDTO; messages: MessageDTO[]; loading: boolean } | null>(() => {
    const root = initialThreadRootId ? initialMessages.find((m) => m.id === initialThreadRootId) : undefined;
    return root ? { root, messages: [root], loading: true } : null;
  });
  const [typing, setTyping] = useState<Record<string, Typing>>({});
  const [savedIds, setSavedIds] = useState<ReadonlySet<string>>(() => new Set(initialSavedIds));
  // Bumped on every pin change seen, so an open pinned list reloads.
  const [pinVersion, setPinVersion] = useState(0);
  const [muted, setMuted] = useState(initialMuted);
  // "New messages" stays where it was when the channel opened, until the person leaves it.
  const [unreadMark] = useState(unread);
  const [jumpDismissed, setJumpDismissed] = useState(false);
  // True when the first unread message is above what's on screen, or not loaded at all.
  const [unreadAbove, setUnreadAbove] = useState(() => !!unread && !initialMessages.some((m) => m.id === unread.firstId));
  const [quote, setQuote] = useState<MessageDTO | null>(null);
  const [forwarding, setForwarding] = useState<MessageDTO | null>(null);
  const [reminding, setReminding] = useState<MessageDTO | null>(null);
  const [pollOpen, setPollOpen] = useState(false);
  const [partnerReadAt, setPartnerReadAt] = useState(initialPartnerReadAt);
  const slug = pathname.split("/")[2] ?? "";

  const listRef = useRef<HTMLUListElement>(null);
  // When opening on a highlighted message, stay there instead of jumping to the newest.
  const stickToBottom = useRef(!highlightId);
  // While newer messages aren't loaded, live ones are skipped; they arrive with "Load newer".
  const hasNewerRef = useRef(initialHasNewer);
  useEffect(() => {
    hasNewerRef.current = hasNewer;
  }, [hasNewer]);
  const prevHeight = useRef<number | null>(null);
  const threadRootId = thread?.root.id ?? null;
  const threadRootRef = useRef<string | null>(null);
  useEffect(() => {
    threadRootRef.current = threadRootId;
  }, [threadRootId]);

  /* ---------------------------- state updates ---------------------------- */

  const addToThread = useCallback((m: MessageDTO) => {
    setThread((t) => (t && (m.threadRootId === t.root.id || m.id === t.root.id) ? { ...t, messages: mergeById(t.messages, [m]) } : t));
  }, []);

  const applyMessage = useCallback(
    (m: MessageDTO, rootReplyCount?: number) => {
      if (m.threadRootId) {
        if (rootReplyCount !== undefined) {
          setMessages((list) => list.map((x) => (x.id === m.threadRootId ? { ...x, replyCount: rootReplyCount } : x)));
        }
        addToThread(m);
      } else if (!hasNewerRef.current) {
        setMessages((list) => (list.some((x) => x.id === m.id) ? list : mergeById(list, [m])));
      }
    },
    [addToThread],
  );

  const applyReactions = useCallback((messageId: string, reactions: MessageDTO["reactions"]) => {
    setMessages((list) => list.map((m) => (m.id === messageId ? { ...m, reactions } : m)));
    setThread((t) => (t ? { ...t, messages: t.messages.map((m) => (m.id === messageId ? { ...m, reactions } : m)) } : t));
  }, []);

  /** Replaces a message wherever it is shown (channel list, open thread). */
  const applyUpdated = useCallback((m: MessageDTO) => {
    const swap = (x: MessageDTO) => (x.id === m.id ? { ...m, replyCount: m.replyCount || x.replyCount } : x);
    setMessages((list) => list.map(swap));
    setThread((t) => (t ? { ...t, root: t.root.id === m.id ? swap(t.root) : t.root, messages: t.messages.map(swap) } : t));
  }, []);

  const applyDeleted = useCallback((messageId: string, threadRootId: string | null, rootReplyCount?: number) => {
    setMessages((list) =>
      list
        .filter((x) => x.id !== messageId)
        .map((x) => (threadRootId && x.id === threadRootId && rootReplyCount !== undefined ? { ...x, replyCount: rootReplyCount } : x)),
    );
    setThread((t) => {
      if (!t) return t;
      if (t.root.id === messageId) return null; // the whole thread is gone
      return { ...t, messages: t.messages.filter((x) => x.id !== messageId) };
    });
  }, []);

  /* ------------------------------ realtime ------------------------------- */

  useEffect(() => {
    return subscribe(channelTopic(channelId), (event: ChannelEvent) => {
      if (event.type === "message.created") {
        applyMessage(event.message, event.rootReplyCount);
        setTyping((t) => {
          if (!(event.message.authorId in t)) return t;
          const rest = { ...t };
          delete rest[event.message.authorId];
          return rest;
        });
      } else if (event.type === "reaction.updated") {
        applyReactions(event.messageId, event.reactions);
      } else if (event.type === "message.updated") {
        applyUpdated(event.message);
        setPinVersion((v) => v + 1);
      } else if (event.type === "message.deleted") {
        applyDeleted(event.messageId, event.threadRootId, event.rootReplyCount);
      } else if (event.type === "message.read") {
        if (event.userId !== currentUser.id) setPartnerReadAt((prev) => (prev === undefined ? prev : !prev || event.at > prev ? event.at : prev));
      } else if (event.type === "typing") {
        setTyping((t) => ({
          ...t,
          [event.userId]: { name: event.userName, threadRootId: event.threadRootId ?? null, until: Date.now() + TYPING_TTL_MS },
        }));
      }
    });
  }, [channelId, subscribe, applyMessage, applyReactions, applyUpdated, applyDeleted, currentUser.id]);

  // Saving is per person; other tabs of the same person follow along.
  useEffect(
    () =>
      subscribe(userTopic(currentUser.id), (event) => {
        if (event.type !== "saved.changed") return;
        setSavedIds((prev) => {
          if (prev.has(event.messageId) === event.saved) return prev;
          const next = new Set(prev);
          if (event.saved) next.add(event.messageId);
          else next.delete(event.messageId);
          return next;
        });
      }),
    [subscribe, currentUser.id],
  );

  // Fill gaps after every (re)connect.
  useEffect(() => {
    if (connectionId === 0) return;
    let cancelled = false;
    (async () => {
      try {
        if (!hasNewerRef.current) {
          const latest = await loadLatestMessages(channelId);
          if (cancelled) return;
          setMessages((list) => mergeById(list, latest.messages));
        }
        if (threadRootRef.current) {
          const rows = await loadThread(channelId, threadRootRef.current);
          if (!cancelled) setThread((t) => (t ? { ...t, messages: mergeById(t.messages, rows) } : t));
        }
      } catch {
        /* next reconnect will retry */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connectionId, channelId]);

  // Expire typing indicators.
  useEffect(() => {
    const id = setInterval(() => {
      setTyping((t) => {
        const now = Date.now();
        const next = Object.fromEntries(Object.entries(t).filter(([, v]) => v.until > now));
        return Object.keys(next).length === Object.keys(t).length ? t : next;
      });
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Load the replies of a thread opened on arrival (a search result that is a reply).
  useEffect(() => {
    if (!initialThreadRootId) return;
    let cancelled = false;
    loadThread(channelId, initialThreadRootId)
      .then((rows) => {
        if (!cancelled) setThread((t) => (t && t.root.id === initialThreadRootId ? { ...t, messages: mergeById(t.messages, rows), loading: false } : t));
      })
      .catch(() => {
        if (!cancelled) setThread((t) => (t ? { ...t, loading: false } : t));
      });
    return () => {
      cancelled = true;
    };
  }, [channelId, initialThreadRootId]);

  /* ------------------------------ scrolling ------------------------------ */

  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (prevHeight.current !== null) {
      el.scrollTop += el.scrollHeight - prevHeight.current; // keep position after prepending
      prevHeight.current = null;
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  // Opening a channel with unread messages starts at the first of them, not at the bottom.
  useLayoutEffect(() => {
    const list = listRef.current;
    const divider = list?.querySelector("[data-unread-divider]");
    if (!list || !divider || highlightId) return;
    divider.scrollIntoView({ block: "start" });
    stickToBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    // Runs once: later messages must not move the view back here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    if (!highlightId) return;
    const id = initialThreadRootId ?? highlightId;
    listRef.current?.querySelector(`[data-message-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center" });
  }, [highlightId, initialThreadRootId]);

  /* ------------------------------- actions ------------------------------- */

  async function jumpToLatest() {
    const latest = await loadLatestMessages(channelId);
    stickToBottom.current = true;
    hasNewerRef.current = false;
    setHasNewer(false);
    setHasMore(latest.hasMore);
    setMessages(latest.messages);
  }

  async function handleSend(body: string, fileIds: string[]) {
    stickToBottom.current = true;
    const res = await sendMessage(channelId, body, null, fileIds, quote?.id ?? null);
    if (res.error) return res.error;
    setQuote(null);
    if (hasNewerRef.current) await jumpToLatest().catch(() => {});
    else if (res.message) applyMessage(res.message, res.rootReplyCount);
  }

  async function handleLoadNewer() {
    if (loadingNewer || messages.length === 0) return;
    setLoadingNewer(true);
    try {
      const page = await loadNewerMessages(channelId, messages[messages.length - 1].id);
      setMessages((list) => mergeById(list, page.messages));
      hasNewerRef.current = page.hasNewer;
      setHasNewer(page.hasNewer);
    } catch {
      /* the button stays; try again */
    } finally {
      setLoadingNewer(false);
    }
  }

  async function handleThreadSend(body: string, fileIds: string[]) {
    if (!thread) return;
    const res = await sendMessage(channelId, body, thread.root.id, fileIds);
    if (res.error) return res.error;
    if (res.message) applyMessage(res.message, res.rootReplyCount);
  }

  async function handleEdit(messageId: string, body: string) {
    const res = await editMessage(channelId, messageId, body);
    if (res.error) return res.error;
    if (res.message) applyUpdated(res.message);
  }

  async function handleDelete(message: MessageDTO) {
    const replies = message.replyCount;
    const warning = replies > 0 ? ` Its ${replies} ${replies === 1 ? "reply stays" : "replies stay"} in the thread.` : "";
    if (!window.confirm(`Delete this message? This can't be undone.${warning}`)) return;
    const res = await deleteMessage(channelId, message.id);
    if (res.error) window.alert(res.error);
  }

  async function handleToggleMute() {
    const next = !muted;
    setMuted(next);
    try {
      await setChannelMuted(channelId, next);
    } catch {
      setMuted(!next);
    }
  }

  async function handleTogglePin(message: MessageDTO) {
    const res = await togglePin(channelId, message.id);
    if (res.error) window.alert(res.error);
  }

  async function handleUnpin(messageId: string) {
    const res = await togglePin(channelId, messageId);
    if (res.error) window.alert(res.error);
  }

  async function handleToggleSave(message: MessageDTO) {
    const res = await toggleSaved(channelId, message.id);
    if (res.error) {
      window.alert(res.error);
      return;
    }
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (res.saved) next.add(message.id);
      else next.delete(message.id);
      return next;
    });
  }

  async function handleReact(messageId: string, emoji: string) {
    const res = await toggleReaction(channelId, messageId, emoji);
    if (res.reactions) applyReactions(messageId, res.reactions);
  }

  async function handleLoadOlder() {
    if (loadingOlder || messages.length === 0) return;
    setLoadingOlder(true);
    try {
      prevHeight.current = listRef.current?.scrollHeight ?? null;
      const page = await loadOlderMessages(channelId, messages[0].id);
      setMessages((list) => mergeById(list, page.messages));
      setHasMore(page.hasMore);
    } catch {
      prevHeight.current = null;
    } finally {
      setLoadingOlder(false);
    }
  }

  async function openThread(root: MessageDTO) {
    setThread({ root, messages: [root], loading: true });
    try {
      const rows = await loadThread(channelId, root.id);
      setThread((t) => (t && t.root.id === root.id ? { ...t, messages: mergeById(t.messages, rows), loading: false } : t));
    } catch {
      setThread((t) => (t ? { ...t, loading: false } : t));
    }
  }

  const typingIn = (rootId: string | null) =>
    Object.values(typing)
      .filter((t) => t.threadRootId === rootId)
      .map((t) => t.name);
  const mainTyping = typingIn(null);
  // "Seen" goes under my latest message once the other person has read past it.
  const lastMine = partnerReadAt ? messages.findLast((m) => m.authorId === currentUser.id && !m.deleted) : undefined;
  const seenId = lastMine && partnerReadAt && partnerReadAt >= lastMine.createdAt ? lastMine.id : null;

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-2 border-b border-black/10 px-3 py-2 sm:px-4 sm:py-3 dark:border-white/15">
          <div className="min-w-0">
            <h1 className="flex min-w-0 items-center gap-1.5 truncate font-semibold">{channelLabel}</h1>
            {topic && (
              <p className="truncate text-xs opacity-60" title={topic}>
                <FormattedInline text={topic} />
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <button
              onClick={() => void handleToggleMute()}
              aria-pressed={muted}
              aria-label={muted ? "Unmute channel" : "Mute channel"}
              title={muted ? "Muted: no unread count or notifications, except mentions. Click to unmute." : "Mute channel"}
              className={`flex items-center rounded-lg border px-2 py-1 text-sm hover:bg-black/5 dark:hover:bg-white/10 ${muted ? "border-amber-500/60 text-amber-700 dark:text-amber-400" : "border-black/15 dark:border-white/20"}`}
            >
              {muted ? <BellOffIcon /> : <BellIcon />}
            </button>
            <PinnedMessages channelId={channelId} version={pinVersion} onUnpin={readOnly ? undefined : handleUnpin} />
            <Link
              href={`${pathname}/files`}
              aria-label="Photos and files"
              title="Photos and files"
              className="flex items-center rounded-lg border border-black/15 px-2 py-1 text-sm hover:bg-black/5 dark:border-white/20 dark:hover:bg-white/10"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <circle cx="9" cy="9" r="2" />
                <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
              </svg>
            </Link>
            {headerExtra}
            {status !== "open" && (
              <span className="whitespace-nowrap text-xs text-amber-600" role="status">
                {status === "connecting" ? "Connecting…" : "Offline, reconnecting…"}
              </span>
            )}
            {!readOnly && <form action={startMeeting.bind(null, channelId)}>
              <button aria-label="Start meeting" title="Start meeting" className="flex items-center gap-1.5 rounded-lg border border-black/15 px-2 py-1 text-sm hover:bg-black/5 sm:px-3 dark:border-white/20 dark:hover:bg-white/10">
                <VideoIcon /> <span className="hidden sm:inline">Start meeting</span>
              </button>
            </form>}
          </div>
        </header>

        {unreadMark && unreadAbove && !jumpDismissed && (
          <div role="status" className="flex items-center justify-center gap-3 border-b border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-sm">
            <span>
              {unreadMark.count} new {unreadMark.count === 1 ? "message" : "messages"}
            </span>
            {messages.some((m) => m.id === unreadMark.firstId) ? (
              <button
                onClick={() => listRef.current?.querySelector("[data-unread-divider]")?.scrollIntoView({ block: "start", behavior: "smooth" })}
                className="font-medium text-blue-600 hover:underline"
              >
                Jump to first unread
              </button>
            ) : (
              <Link href={`${pathname}?m=${unreadMark.firstId}`} className="font-medium text-blue-600 hover:underline">
                Jump to first unread
              </Link>
            )}
            <button onClick={() => setJumpDismissed(true)} aria-label="Dismiss" className="rounded p-0.5 opacity-60 hover:opacity-100">
              <CloseIcon size={14} />
            </button>
          </div>
        )}
        <ul
          ref={listRef}
          aria-label="Messages"
          className="flex-1 space-y-1 overflow-y-auto overflow-x-hidden p-1 sm:p-2"
          onScroll={(e) => {
            const el = e.currentTarget;
            stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            if (unreadMark) {
              const divider = el.querySelector("[data-unread-divider]");
              const above = divider ? divider.getBoundingClientRect().bottom < el.getBoundingClientRect().top : true;
              if (above !== unreadAbove) setUnreadAbove(above);
            }
          }}
        >
          {hasMore && (
            <li className="py-2 text-center">
              <button onClick={handleLoadOlder} disabled={loadingOlder} className="text-sm text-blue-600 hover:underline disabled:opacity-50">
                {loadingOlder ? "Loading…" : "Load older messages"}
              </button>
            </li>
          )}
          {messages.length === 0 && (
            <li className="p-6 text-center text-sm opacity-60">No messages yet. Say hello!</li>
          )}
          {messages.map((m) => (
            <MessageWithDivider key={m.id} newMessages={m.id === unreadMark?.firstId}>
            <MessageItem
              key={m.id}
              message={m}
              currentUserId={currentUser.id}
              canModerate={canModerate}
              onReact={handleReact}
              onOpenThread={openThread}
              onEdit={readOnly ? undefined : handleEdit}
              onDelete={readOnly ? undefined : handleDelete}
              readOnly={readOnly}
              highlighted={m.id === highlightId}
              saved={savedIds.has(m.id)}
              onToggleSave={handleToggleSave}
              onTogglePin={readOnly ? undefined : handleTogglePin}
              onQuote={readOnly ? undefined : setQuote}
              onForward={setForwarding}
              onRemind={setReminding}
            />
            {m.id === seenId && (
              <li data-seen className="-mt-1 px-3 pb-1 text-right text-xs text-muted" title={new Date(partnerReadAt!).toLocaleString()} suppressHydrationWarning>
                Seen
              </li>
            )}
            </MessageWithDivider>
          ))}
          {hasNewer && (
            <li className="flex items-center justify-center gap-4 py-2 text-sm">
              <button onClick={handleLoadNewer} disabled={loadingNewer} className="text-blue-600 hover:underline disabled:opacity-50">
                {loadingNewer ? "Loading…" : "Load newer messages"}
              </button>
              <button onClick={() => void jumpToLatest()} className="text-blue-600 hover:underline">Jump to latest</button>
            </li>
          )}
        </ul>

        <p className="h-5 px-4 text-xs opacity-60" aria-live="polite">
          {mainTyping.length > 0 && `${mainTyping.join(", ")} ${mainTyping.length > 1 ? "are" : "is"} typing…`}
        </p>
{dmPartner && !readOnly && <DmStatusNote userId={dmPartner.id} name={dmPartner.name} />}
{readOnly ? (
          <p role="status" className="border-t border-black/10 bg-amber-500/10 p-4 text-center text-sm dark:border-white/15">
            This channel is archived. You can read it, but no one can post.
          </p>
        ) : (
          <Composer
            channelId={channelId}
            placeholder={composerPlaceholder}
            onSend={handleSend}
            mentionCandidates={mentionCandidates}
            draftKey={draftKey(currentUser.id, channelId)}
            quote={quote}
            onClearQuote={() => setQuote(null)}
            onPoll={() => setPollOpen(true)}
            onBuzz={async () => {
              stickToBottom.current = true;
              const res = await sendBuzz(channelId);
              if (res.error) return res.error;
              if (hasNewerRef.current) await jumpToLatest().catch(() => {});
              else if (res.message) applyMessage(res.message);
            }}
            onTyping={() => send({ type: "typing", topic: channelTopic(channelId) })}
          />
        )}
      </div>

      {thread && (
        <ThreadPanel
          key={thread.root.id}
          draftKey={draftKey(currentUser.id, channelId, thread.root.id)}
          channelId={channelId}
          messages={thread.messages}
          loading={thread.loading}
          typingNames={typingIn(thread.root.id)}
          currentUserId={currentUser.id}
          highlightId={highlightId}
          savedIds={savedIds}
          onToggleSave={handleToggleSave}
          onTogglePin={readOnly ? undefined : handleTogglePin}
          onForward={setForwarding}
          onRemind={setReminding}
          onClose={() => setThread(null)}
          onReact={handleReact}
          onEdit={handleEdit}
          onDelete={handleDelete}
          canModerate={canModerate}
          readOnly={readOnly}
          onSend={handleThreadSend}
          mentionCandidates={mentionCandidates}
          onTyping={() => send({ type: "typing", topic: channelTopic(channelId), threadRootId: thread.root.id })}
        />
      )}
      {pollOpen && <PollDialog channelId={channelId} onClose={() => setPollOpen(false)} />}
      {forwarding && <ForwardDialog slug={slug} message={forwarding} onClose={() => setForwarding(null)} />}
      {reminding && <RemindDialog message={reminding} onClose={() => setReminding(null)} />}
    </div>
  );
}

/** A message, with the "New messages" line above it when it's the first unread one. */
function MessageWithDivider({ newMessages, children }: { newMessages: boolean; children: React.ReactNode }) {
  if (!newMessages) return children;
  return (
    <>
      <li role="separator" aria-label="New messages" data-unread-divider className="flex scroll-mt-2 items-center gap-2 px-3 py-1 text-xs font-medium text-red-600">
        <span className="h-px flex-1 bg-red-500/50" />
        New messages
        <span className="h-px flex-1 bg-red-500/50" />
      </li>
      {children}
    </>
  );
}
