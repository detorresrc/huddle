import { notFound } from "next/navigation";
import { z } from "zod";
import { canAccessChannel } from "@huddle/db";
import { ChannelMembers } from "@/components/channel-members";
import { ChannelOptions } from "@/components/channel-options";
import { ChatView } from "@/components/chat-view";
import { ChannelIcon } from "@/components/icons";
import { getDmTitle, listAddableMembers, listChannelMembers, listTeamMembers } from "@/lib/channels";
import { db } from "@/lib/db";
import { listChannelMessages } from "@/lib/messages";
import { getChannelInTeam, getMembership, requireUser } from "@/lib/session";

export default async function ChannelPage({ params }: { params: Promise<{ slug: string; channelId: string }> }) {
  const { slug, channelId } = await params;
  if (!z.uuid().safeParse(channelId).success) notFound();

  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();
  const channel = await getChannelInTeam(membership.team.id, channelId);
  if (!channel || !(await canAccessChannel(db, user.id, channel.id))) notFound();

  const { messages, hasMore } = await listChannelMessages(channel.id);
  const isTeamAdmin = membership.role === "owner" || membership.role === "admin";
  // Channel creators and team owners/admins manage a channel.
  const canManage = channel.createdBy === user.id || isTeamAdmin;
  const archived = !!channel.archivedAt;
  const isGroupDm = channel.type === "dm" && channel.name.startsWith("gdm_");

  let label: React.ReactNode = (
    <>
      <ChannelIcon type={channel.type} /> {channel.name}
    </>
  );
  let placeholder = `Message #${channel.name}`;
  let mentionable: { id: string; name: string }[] = [];
  let members: { id: string; name: string }[] = [];

  if (channel.type === "public") {
    mentionable = (await listTeamMembers(membership.team.id)).filter((m) => m.id !== user.id);
  } else {
    members = await listChannelMembers(channel.id);
    mentionable = members.filter((m) => m.id !== user.id);
  }
  if (channel.type === "dm") {
    const title = await getDmTitle(channel.id, user.id);
    label = title;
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
      {channel.type !== "dm" && canManage && <ChannelOptions slug={slug} channelId={channel.id} archived={archived} />}
    </>
  );

  return (
    <ChatView
      key={channel.id}
      channelId={channel.id}
      channelLabel={label}
      composerPlaceholder={placeholder}
      headerExtra={headerExtra}
      mentionCandidates={mentionable}
      canModerate={isTeamAdmin}
      readOnly={archived}
      currentUser={{ id: user.id, name: user.name }}
      initialMessages={messages}
      initialHasMore={hasMore}
    />
  );
}
