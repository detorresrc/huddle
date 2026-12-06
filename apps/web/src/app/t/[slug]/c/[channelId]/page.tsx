import { notFound } from "next/navigation";
import { z } from "zod";
import { ChannelMembers } from "@/components/channel-members";
import { ChatView } from "@/components/chat-view";
import { ChannelIcon } from "@/components/icons";
import { getDmPartnerName, listAddableMembers, listChannelMembers, listTeamMembers } from "@/lib/channels";
import { listChannelMessages } from "@/lib/messages";
import { getChannelInTeam, getMembership, requireUser } from "@/lib/session";
import { canAccessChannel } from "@huddle/db";
import { db } from "@/lib/db";

export default async function ChannelPage({ params }: { params: Promise<{ slug: string; channelId: string }> }) {
  const { slug, channelId } = await params;
  if (!z.uuid().safeParse(channelId).success) notFound();

  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();
  const channel = await getChannelInTeam(membership.team.id, channelId);
  if (!channel || !(await canAccessChannel(db, user.id, channel.id))) notFound();

  const { messages, hasMore } = await listChannelMessages(channel.id);

  let label: React.ReactNode = (
    <>
      <ChannelIcon type="public" /> {channel.name}
    </>
  );
  let placeholder = `Message #${channel.name}`;
  let headerExtra: React.ReactNode;
  let mentionable: { id: string; name: string }[] = [];
  if (channel.type === "public") {
    mentionable = (await listTeamMembers(membership.team.id)).filter((m) => m.id !== user.id);
  } else if (channel.type === "dm") {
    const partner = await getDmPartnerName(channel.id, user.id);
    label = partner;
    placeholder = `Message ${partner}`;
  } else if (channel.type === "private") {
    const [members, candidates] = await Promise.all([
      listChannelMembers(channel.id),
      listAddableMembers(membership.team.id, channel.id),
    ]);
    label = (
      <>
        <ChannelIcon type="private" /> {channel.name}
      </>
    );
    mentionable = members.filter((m) => m.id !== user.id);
    headerExtra = <ChannelMembers slug={slug} channelId={channel.id} members={members} candidates={candidates} />;
  }

  return (
    <ChatView
      key={channel.id}
      channelId={channel.id}
      channelLabel={label}
      composerPlaceholder={placeholder}
      headerExtra={headerExtra}
      mentionCandidates={mentionable}
      canModerate={membership.role === "owner" || membership.role === "admin"}
      currentUser={{ id: user.id, name: user.name }}
      initialMessages={messages}
      initialHasMore={hasMore}
    />
  );
}
