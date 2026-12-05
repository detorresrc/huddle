import { notFound } from "next/navigation";
import { z } from "zod";
import { ChatView } from "@/components/chat-view";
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

  return (
    <ChatView
      key={channel.id}
      channelId={channel.id}
      channelName={channel.name}
      currentUser={{ id: user.id, name: user.name }}
      initialMessages={messages}
      initialHasMore={hasMore}
    />
  );
}
