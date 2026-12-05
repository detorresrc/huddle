import { notFound } from "next/navigation";
import { z } from "zod";
import { getChannelInTeam, getMembership, requireUser } from "@/lib/session";

export default async function ChannelPage({ params }: { params: Promise<{ slug: string; channelId: string }> }) {
  const { slug, channelId } = await params;
  if (!z.uuid().safeParse(channelId).success) notFound();

  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();
  const channel = await getChannelInTeam(membership.team.id, channelId);
  if (!channel) notFound();

  return (
    <>
      <header className="border-b border-black/10 px-4 py-3 dark:border-white/15">
        <h1 className="font-semibold"># {channel.name}</h1>
      </header>
      <div className="flex flex-1 items-center justify-center opacity-60">Messages arrive in the next step.</div>
    </>
  );
}
