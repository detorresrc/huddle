import { notFound, redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { channels } from "@huddle/db";
import { db } from "@/lib/db";
import { getMembership, requireUser } from "@/lib/session";

export default async function TeamHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();

  const [first] = await db
    .select({ id: channels.id })
    .from(channels)
    .where(eq(channels.teamId, membership.team.id))
    .orderBy(asc(channels.name))
    .limit(1);
  if (!first) notFound();
  redirect(`/t/${slug}/c/${first.id}`);
}
