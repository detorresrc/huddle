"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ChannelEvent, ClientMessage, ServerFrame } from "@huddle/shared/events";

type Handler = (event: ChannelEvent) => void;
type Status = "connecting" | "open" | "closed";

interface RealtimeApi {
  status: Status;
  /** Increments each time the socket (re)opens, so views can refetch missed data. */
  connectionId: number;
  subscribe: (topic: string, handler: Handler) => () => void;
  send: (msg: ClientMessage) => void;
}

const Ctx = createContext<RealtimeApi | null>(null);

export function useRealtime() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useRealtime must be used inside RealtimeProvider");
  return ctx;
}

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>("connecting");
  const [connectionId, setConnectionId] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);
  const handlers = useRef(new Map<string, Set<Handler>>());

  const rawSend = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  useEffect(() => {
    let stopped = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function connect() {
      if (stopped) return;
      setStatus("connecting");
      try {
        const res = await fetch("/api/realtime/ticket", { cache: "no-store" });
        if (!res.ok) throw new Error(`ticket ${res.status}`);
        const { ticket, url } = (await res.json()) as { ticket: string; url: string };
        if (stopped) return;

        const ws = new WebSocket(`${url}?ticket=${encodeURIComponent(ticket)}`);
        wsRef.current = ws;

        ws.onopen = () => {
          attempt = 0;
          for (const topic of handlers.current.keys()) ws.send(JSON.stringify({ type: "subscribe", topic }));
          setStatus("open");
          setConnectionId((n) => n + 1);
        };
        ws.onmessage = (e) => {
          let frame: ServerFrame;
          try {
            frame = JSON.parse(e.data);
          } catch {
            return;
          }
          if (!frame.event) return;
          for (const h of handlers.current.get(frame.topic) ?? []) h(frame.event);
        };
        ws.onclose = () => {
          if (wsRef.current === ws) wsRef.current = null;
          if (stopped) return;
          setStatus("closed");
          const delay = Math.min(15000, 500 * 2 ** attempt++) + Math.random() * 300;
          timer = setTimeout(connect, delay);
        };
      } catch {
        if (stopped) return;
        setStatus("closed");
        const delay = Math.min(15000, 500 * 2 ** attempt++) + Math.random() * 300;
        timer = setTimeout(connect, delay);
      }
    }

    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, []);

  const subscribe = useCallback(
    (topic: string, handler: Handler) => {
      let set = handlers.current.get(topic);
      if (!set) {
        handlers.current.set(topic, (set = new Set()));
        rawSend({ type: "subscribe", topic });
      }
      set.add(handler);
      return () => {
        const s = handlers.current.get(topic);
        if (!s) return;
        s.delete(handler);
        if (s.size === 0) {
          handlers.current.delete(topic);
          rawSend({ type: "unsubscribe", topic });
        }
      };
    },
    [rawSend],
  );

  const value = useMemo(
    () => ({ status, connectionId, subscribe, send: rawSend }),
    [status, connectionId, subscribe, rawSend],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
