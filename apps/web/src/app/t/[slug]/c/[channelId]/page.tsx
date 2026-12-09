import { notFound } from "next/navigation";
import { z } from "zod";
import { canAccessChannel } from "@huddle/db";
import { ChannelMembers } from "@/components/channel-members";
import { ChannelOptions } from "@/components/channel-options";
import { ChatView } from "@/components/chat-view";
import { StatusBadge, StatusDot } from "@/components/presence-provider";
import { ChannelIcon } from "@/components/icons";
import { getDmTitle, listAddableMembers, listChannelMembers, listTeamMembers } from "@/lib/channels";
import { db } from "@/lib/db";
import { listChannelMessages, listMessagesAround } from "@/lib/messages";
import { savedIdsInChannel } from "@/lib/pins";
import { channelReadState, partnerReadAt } from "@/lib/unread";
import { getChannelInTeam, getMembership, requireUser } from "@/lib/session";

export default async function ChannelPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; channelId: string }>;
  searchParams: Promise<{ m?: string | string[] }>;
}) {
  const { slug, channelId } = await params;
  const { m } = await searchParams;
  // `?m=<message id>` opens the channel at that message (used by search results).
  const jumpTo = typeof m === "string" && z.uuid().safeParse(m).success ? m : undefined;
  if (!z.uuid().safeParse(channelId).success) notFound();

  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();
  const channel = await getChannelInTeam(membership.team.id, channelId);
  if (!channel || !(await canAccessChannel(db, user.id, channel.id))) notFound();

  const around = jumpTo ? await listMessagesAround(channel.id, jumpTo) : null;
  const { messages, hasMore } = around ?? (await listChannelMessages(channel.id));
  const [savedIds, readState] = await Promise.all([savedIdsInChannel(user.id, channel.id), channelReadState(channel.id, user.id)]);
  const isTeamAdmin = membership.role === "owner" || membership.role === "admin";
  // Channel creators and team owners/admins manage a channel.
  const canManage = channel.createdBy === user.id || isTeamAdmin;
  const archived = !!channel.archivedAt;
  const isGroupDm = channel.type === "dm" && channel.name.startsWith("gdm_");
  const partnerRead = channel.type === "dm" && !isGroupDm ? await partnerReadAt(channel.id, user.id) : undefined;

  let label: React.ReactNode = (
    <>
      <ChannelIcon type={channel.type} /> {channel.name}
    </>
  );
  let placeholder = `Message #${channel.name}`;
  let mentionable: { id: string; name: string }[] = [];
  let members: { id: string; name: string }[] = [];
  let dmPartner: { id: string; name: string } | undefined;

  if (channel.type === "public") {
    mentionable = (await listTeamMembers(membership.team.id)).filter((m) => m.id !== user.id);
  } else {
    members = await listChannelMembers(channel.id);
    mentionable = members.filter((m) => m.id !== user.id);
  }
  if (channel.type === "dm") {
    const title = await getDmTitle(channel.id, user.id);
    const others = members.filter((m) => m.id !== user.id);
    if (!isGroupDm && others.length === 1) dmPartner = others[0];
    label = (
      <>
        {!isGroupDm && others.length === 1 && <StatusDot userId={others[0].id} />} {title}
        {!isGroupDm && others.length === 1 && <StatusBadge userId={others[0].id} />}
      </>
    );
    placeholder = `Message ${title}`;
  }

  const headerExtra = (
    <>
      {(channel.type === "private" || isGroupDm) && (
        <ChannelMembers
          slug={slug}
          channelId={channel.id}
          members={members}
          candidates={channel.type === "private" && !archived ? await listAddableMembers(membership.team.id, channel.id) : []}
          currentUserId={user.id}
          canRemove={channel.type === "private" && canManage}
          leaveLabel={isGroupDm ? "Leave conversation" : "Leave channel"}
        />
      )}
      {channel.type !== "dm" && canManage && <ChannelOptions slug={slug} channelId={channel.id} name={channel.name} topic={channel.topic} archived={archived} />}
    </>
  );

  return (
    <ChatView
      key={`${channel.id}:${around ? jumpTo : ""}`}
      channelId={channel.id}
      channelLabel={label}
      topic={channel.type === "dm" ? null : channel.topic}
      composerPlaceholder={placeholder}
      headerExtra={headerExtra}
      mentionCandidates={mentionable}
      canModerate={isTeamAdmin}
      readOnly={archived}
      currentUser={{ id: user.id, name: user.name }}
      initialMessages={messages}
      initialHasMore={hasMore}
      initialHasNewer={around?.hasNewer ?? false}
      highlightId={around ? jumpTo : undefined}
      initialThreadRootId={around?.threadRootId ?? null}
      initialSavedIds={savedIds}
      unread={around ? null : readState.unread}
      initialMuted={readState.muted}
      initialPartnerReadAt={partnerRead}
      dmPartner={dmPartner}
    />
  );
}
