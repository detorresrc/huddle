import { notFound, redirect } from "next/navigation";
import { listSidebarChannels } from "@/lib/channels";
import { getMembership, requireUser } from "@/lib/session";

export default async function TeamHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();

  const [first] = await listSidebarChannels(membership.team.id, user.id);
  if (!first) notFound();
  redirect(`/t/${slug}/c/${first.id}`);
}
