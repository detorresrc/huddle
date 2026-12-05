"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { channelTopic, type ChannelEvent, type MessageDTO } from "@huddle/shared/events";
import {
  loadLatestMessages,
  loadOlderMessages,
  loadThread,
  sendMessage,
  toggleReaction,
} from "@/app/chat-actions";
import { startMeeting } from "@/app/meeting-actions";
import { Composer } from "./composer";
import { VideoIcon } from "./icons";
import { MessageItem } from "./message-item";
import { useRealtime } from "./realtime-provider";
import { ThreadPanel } from "./thread-panel";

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
  composerPlaceholder,
  headerExtra,
  mentionCandidates,
  currentUser,
  initialMessages,
  initialHasMore,
}: {
  channelId: string;
  /** Heading content, e.g. a channel icon and name, or a person's name. */
  channelLabel: React.ReactNode;
  composerPlaceholder: string;
  headerExtra?: React.ReactNode;
  mentionCandidates: { id: string; name: string }[];
  currentUser: { id: string; name: string };
  initialMessages: MessageDTO[];
  initialHasMore: boolean;
}) {
  const { subscribe, send, status, connectionId } = useRealtime();
  const [messages, setMessages] = useState(initialMessages);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [thread, setThread] = useState<{ root: MessageDTO; messages: MessageDTO[]; loading: boolean } | null>(null);
  const [typing, setTyping] = useState<Record<string, Typing>>({});

  const listRef = useRef<HTMLUListElement>(null);
  const stickToBottom = useRef(true);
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
      } else {
        setMessages((list) => (list.some((x) => x.id === m.id) ? list : mergeById(list, [m])));
      }
    },
    [addToThread],
  );

  const applyReactions = useCallback((messageId: string, reactions: MessageDTO["reactions"]) => {
    setMessages((list) => list.map((m) => (m.id === messageId ? { ...m, reactions } : m)));
    setThread((t) => (t ? { ...t, messages: t.messages.map((m) => (m.id === messageId ? { ...m, reactions } : m)) } : t));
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
      } else if (event.type === "typing") {
        setTyping((t) => ({
          ...t,
          [event.userId]: { name: event.userName, threadRootId: event.threadRootId ?? null, until: Date.now() + TYPING_TTL_MS },
        }));
      }
    });
  }, [channelId, subscribe, applyMessage, applyReactions]);

  // Fill gaps after every (re)connect.
  useEffect(() => {
    if (connectionId === 0) return;
    let cancelled = false;
    (async () => {
      try {
        const latest = await loadLatestMessages(channelId);
        if (cancelled) return;
        setMessages((list) => mergeById(list, latest.messages));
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

  /* ------------------------------- actions ------------------------------- */

  async function handleSend(body: string, fileIds: string[]) {
    stickToBottom.current = true;
    const res = await sendMessage(channelId, body, null, fileIds);
    if (res.error) return res.error;
    if (res.message) applyMessage(res.message, res.rootReplyCount);
  }

  async function handleThreadSend(body: string, fileIds: string[]) {
    if (!thread) return;
    const res = await sendMessage(channelId, body, thread.root.id, fileIds);
    if (res.error) return res.error;
    if (res.message) applyMessage(res.message, res.rootReplyCount);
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

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-black/10 px-4 py-3 dark:border-white/15">
          <h1 className="flex items-center gap-1.5 font-semibold">{channelLabel}</h1>
          <div className="flex items-center gap-3">
            {headerExtra}
            {status !== "open" && (
              <span className="text-xs text-amber-600" role="status">
                {status === "connecting" ? "Connecting…" : "Offline, reconnecting…"}
              </span>
            )}
            <form action={startMeeting.bind(null, channelId)}>
              <button className="flex items-center gap-1.5 rounded-lg border border-black/15 px-3 py-1 text-sm hover:bg-black/5 dark:border-white/20 dark:hover:bg-white/10">
                <VideoIcon /> Start meeting
              </button>
            </form>
          </div>
        </header>

        <ul
          ref={listRef}
          aria-label="Messages"
          className="flex-1 space-y-1 overflow-y-auto p-2"
          onScroll={(e) => {
            const el = e.currentTarget;
            stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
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
            <MessageItem key={m.id} message={m} currentUserId={currentUser.id} onReact={handleReact} onOpenThread={openThread} />
          ))}
        </ul>

        <p className="h-5 px-4 text-xs opacity-60" aria-live="polite">
          {mainTyping.length > 0 && `${mainTyping.join(", ")} ${mainTyping.length > 1 ? "are" : "is"} typing…`}
        </p>
        <Composer
          channelId={channelId}
          placeholder={composerPlaceholder}
          onSend={handleSend}
          mentionCandidates={mentionCandidates}
          onTyping={() => send({ type: "typing", topic: channelTopic(channelId) })}
        />
      </div>

      {thread && (
        <ThreadPanel
          channelId={channelId}
          messages={thread.messages}
          loading={thread.loading}
          typingNames={typingIn(thread.root.id)}
          currentUserId={currentUser.id}
          onClose={() => setThread(null)}
          onReact={handleReact}
          onSend={handleThreadSend}
          mentionCandidates={mentionCandidates}
          onTyping={() => send({ type: "typing", topic: channelTopic(channelId), threadRootId: thread.root.id })}
        />
      )}
    </div>
  );
}
