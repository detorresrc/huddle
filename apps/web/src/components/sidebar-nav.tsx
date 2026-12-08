"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BellIcon, BellOffIcon, BookmarkIcon, CalendarIcon, ChannelIcon, UsersIcon } from "./icons";
import { StatusBadge, StatusDot } from "./presence-provider";
import { useUnread } from "./unread-provider";

/** `userId` is set for one-to-one DMs, to show that person's status. */
type Item = { id: string; label: string; type?: string; userId?: string; muted?: boolean };

function Badge({ count, mention }: { count: number; mention?: boolean }) {
  if (!count) return null;
  return (
    <span
      aria-label={`${count} unread`}
      className={`ml-auto shrink-0 rounded-full px-1.5 text-xs font-medium text-white ${mention ? "bg-red-600" : "bg-blue-600"}`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

export function SidebarNav({
  slug,
  channels,
  archived = [],
  dms,
}: {
  slug: string;
  channels: Item[];
  /** Read-only channels, listed separately. */
  archived?: Item[];
  dms: Item[];
}) {
  const pathname = usePathname();
  const { counts, mentions, activity } = useUnread();

  const row = (item: Item) => {
    const href = `/t/${slug}/c/${item.id}`;
    const active = pathname === href;
    // Muted: no unread count or bold name; a mention still shows.
    const mention = !!mentions[item.id];
    const unread = item.muted && !mention ? 0 : (counts[item.id] ?? 0);
    return (
      <Link
        key={item.id}
        href={href}
        aria-current={active ? "page" : undefined}
        data-muted={item.muted || undefined}
        className={`flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-black/5 dark:hover:bg-white/10 ${active ? "bg-black/10 dark:bg-white/15" : ""} ${unread ? "font-semibold" : ""} ${item.muted && !active ? "opacity-60" : ""}`}
      >
        {item.userId ? (
          <span className="flex w-3.5 shrink-0 justify-center"><StatusDot userId={item.userId} /></span>
        ) : item.type === "group" ? (
          <UsersIcon size={14} aria-label="Group conversation" className="inline-block shrink-0 opacity-70" />
        ) : (
          item.type && <ChannelIcon type={item.type} size={14} className="inline-block shrink-0 opacity-70" />
        )}
        <span className="truncate">{item.label}</span>
        {item.userId && <StatusBadge userId={item.userId} />}
        {item.muted && <BellOffIcon size={12} aria-label="Muted" role="img" aria-hidden={false} className="inline-block shrink-0 opacity-60" />}
        <Badge count={unread} mention={mention} />
      </Link>
    );
  };

  return (
    <nav className="flex-[1_0_auto] space-y-1" aria-label="Channels">
      <Link
        href={`/t/${slug}/activity`}
        className={`flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-black/5 dark:hover:bg-white/10 ${pathname.endsWith("/activity") ? "bg-black/10 dark:bg-white/15" : ""}`}
      >
        <BellIcon size={14} />
        <span>Activity</span>
        <Badge count={activity} mention />
      </Link>
      <Link
        href={`/t/${slug}/calendar`}
        className={`flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-black/5 dark:hover:bg-white/10 ${pathname.includes("/calendar") ? "bg-black/10 dark:bg-white/15" : ""}`}
      >
        <CalendarIcon size={14} />
        <span>Calendar</span>
      </Link>
      <Link
        href={`/t/${slug}/members`}
        aria-current={pathname.endsWith("/members") ? "page" : undefined}
        className={`flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-black/5 dark:hover:bg-white/10 ${pathname.endsWith("/members") ? "bg-black/10 dark:bg-white/15" : ""}`}
      >
        <UsersIcon size={14} />
        <span>Members</span>
      </Link>
      <Link
        href={`/t/${slug}/saved`}
        aria-current={pathname.endsWith("/saved") ? "page" : undefined}
        className={`flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-black/5 dark:hover:bg-white/10 ${pathname.endsWith("/saved") ? "bg-black/10 dark:bg-white/15" : ""}`}
      >
        <BookmarkIcon size={14} />
        <span>Saved</span>
      </Link>
      <h3 className="pt-3 text-xs font-medium uppercase tracking-wide opacity-60">Channels</h3>
      {channels.map(row)}
      {archived.length > 0 && (
        <details className="pt-1">
          <summary className="cursor-pointer select-none px-2 py-1 text-xs opacity-60">Archived ({archived.length})</summary>
          <div className="opacity-70">{archived.map(row)}</div>
        </details>
      )}
      <h3 className="pt-3 text-xs font-medium uppercase tracking-wide opacity-60">Direct messages</h3>
      {dms.map(row)}
    </nav>
  );
}
