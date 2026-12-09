import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { canAccessChannel } from "@huddle/db";
import { ChannelMedia } from "@/components/channel-media";
import { ChannelIcon } from "@/components/icons";
import { getDmTitle } from "@/lib/channels";
import { db } from "@/lib/db";
import { channelMedia } from "@/lib/files";
import { getChannelInTeam, getMembership, requireUser } from "@/lib/session";

export default async function ChannelFilesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; channelId: string }>;
  searchParams: Promise<{ tab?: string; before?: string }>;
}) {
  const { slug, channelId } = await params;
  const sp = await searchParams;
  if (!z.uuid().safeParse(channelId).success) notFound();
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();
  const channel = await getChannelInTeam(membership.team.id, channelId);
  if (!channel || !(await canAccessChannel(db, user.id, channel.id))) notFound();

  const tab = sp.tab === "files" ? "files" : "photos";
  const before = sp.before && !Number.isNaN(Date.parse(sp.before)) ? new Date(sp.before) : undefined;
  const { items, more } = await channelMedia(channel.id, tab, before);
  const title = channel.type === "dm" ? await getDmTitle(channel.id, user.id) : channel.name;
  const base = `/t/${slug}/c/${channel.id}`;

  return (
    <>
      <header className="flex items-center gap-3 border-b border-black/10 px-3 py-2 sm:px-4 sm:py-3 dark:border-white/15">
        <Link href={base} aria-label="Back to the conversation" className="rounded p-1 text-muted hover:bg-black/5 hover:text-foreground dark:hover:bg-white/10">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5M11 18l-6-6 6-6" />
          </svg>
        </Link>
        <h1 className="flex min-w-0 items-center gap-1.5 truncate font-semibold">
          {channel.type !== "dm" && <ChannelIcon type={channel.type} />} {title}
          <span className="font-normal text-muted">· Photos &amp; files</span>
        </h1>
      </header>
      <nav aria-label="Show" className="flex gap-1 border-b border-black/10 px-3 dark:border-white/15">
        {(["photos", "files"] as const).map((t) => (
          <Link
            key={t}
            href={`${base}/files${t === "files" ? "?tab=files" : ""}`}
            aria-current={tab === t ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === t ? "border-brand-600 text-foreground" : "border-transparent text-muted hover:text-foreground"}`}
          >
            {t === "photos" ? "Photos" : "Files and audio"}
          </Link>
        ))}
      </nav>
      <div className="flex-1 overflow-y-auto p-3 sm:p-4">
        <ChannelMedia
          key={`${tab}:${sp.before ?? ""}`}
          tab={tab}
          items={items}
          chatHref={base}
          moreHref={more ? `${base}/files?${tab === "files" ? "tab=files&" : ""}before=${encodeURIComponent(items[items.length - 1].createdAt)}` : null}
        />
      </div>
    </>
  );
}
