import { notFound } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { CopyLink } from "@/components/copy-link";
import { EmailInviteForm } from "@/components/email-invite-form";
import { LocalTime } from "@/components/local-time";
import { StatusBadge, StatusDot } from "@/components/presence-provider";
import { CancelInvitation, DeleteTeamForm, MemberControls, RenameTeamForm, ResetInviteLink } from "@/components/team-admin";
import { appUrl } from "@/lib/app-url";
import { getMembership, requireUser } from "@/lib/session";
import { can, listMembers, listPendingInvitations, type Role } from "@/lib/team-admin";

const ROLE_LABEL: Record<Role, string> = { owner: "Owner", admin: "Admin", member: "Member" };

function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-label={title} className="scroll-mt-4 space-y-3 rounded-xl border border-black/10 p-4 dark:border-white/15">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export default async function MembersPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ "owner-leave"?: string }>;
}) {
  const { slug } = await params;
  const ownerTriedToLeave = !!(await searchParams)["owner-leave"];
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();
  const { team } = membership;
  const role = membership.role as Role;
  const manager = can.manageInvites(role);

  const [members, invitations] = await Promise.all([listMembers(team.id), manager ? listPendingInvitations(team.id) : []]);

  return (
    <>
      <header className="border-b border-black/10 px-3 py-2 sm:px-4 sm:py-3 dark:border-white/15">
        <h1 className="font-semibold">Members · {members.length}</h1>
      </header>
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl space-y-5 p-3 sm:p-4">
          {ownerTriedToLeave && (
            <p role="alert" className="rounded-lg bg-amber-500/10 p-3 text-sm">
              You own this team, so you can&apos;t leave it yet. Make someone else the owner below, then leave. Or delete the team.
            </p>
          )}

          {manager && (
            <Section id="invite" title="Invite people">
              <div className="space-y-1 text-sm">
                <p className="font-medium">Invite link</p>
                <p className="text-xs opacity-70">Anyone with this link can join the team, and create an account if they don&apos;t have one.</p>
                <CopyLink url={`${appUrl()}/join/${team.inviteCode}`} />
              </div>
              <ResetInviteLink slug={slug} />
              <div className="border-t border-black/10 pt-3 dark:border-white/15">
                <EmailInviteForm slug={slug} />
              </div>
              {invitations.length > 0 && (
                <div className="space-y-1">
                  <p className="text-sm font-medium">Waiting to be accepted</p>
                  <ul aria-label="Pending invitations" className="divide-y divide-black/5 text-sm dark:divide-white/10">
                    {invitations.map((inv) => (
                      <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                        <span className="min-w-0 truncate">{inv.email}</span>
                        <span className="flex items-center gap-3 text-xs opacity-70">
                          <span>
                            by {inv.invitedBy}, expires <LocalTime iso={inv.expiresAt.toISOString()} options={{ month: "short", day: "numeric" }} />
                          </span>
                          <CancelInvitation slug={slug} id={inv.id} email={inv.email} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Section>
          )}

          <Section title="People">
            <ul aria-label="Team members" className="divide-y divide-black/5 dark:divide-white/10">
              {members.map((m) => (
                <li key={m.id} data-member={m.name} className="flex flex-wrap items-center gap-3 py-2">
                  <Avatar name={m.name} image={m.image} size={32} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-sm font-medium">
                      <StatusDot userId={m.id} />
                      <span className="truncate">{m.name}</span>
                      {m.id === user.id && <span className="text-xs font-normal opacity-60">(you)</span>}
                      <StatusBadge userId={m.id} />
                    </p>
                    <p className="truncate text-xs opacity-60">
                      {/* Email addresses are shown to owners and admins only. */}
                      {manager && <>{m.email} · </>}
                      joined <LocalTime iso={m.joinedAt.toISOString()} options={{ month: "short", day: "numeric", year: "numeric" }} />
                    </p>
                  </div>
                  {/* The owner sees a role dropdown for everyone else instead of the badge. */}
                  {!(can.changeRoles(role) && m.role !== "owner" && m.id !== user.id) && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${m.role === "owner" ? "bg-amber-500/15 text-amber-800 dark:text-amber-300" : m.role === "admin" ? "bg-blue-500/15 text-blue-800 dark:text-blue-300" : "bg-black/5 dark:bg-white/10"}`}
                  >
                    {ROLE_LABEL[m.role as Role]}
                  </span>
                  )}
                  <div className="w-full sm:w-auto">
                    <MemberControls slug={slug} member={{ id: m.id, name: m.name, role: m.role as Role }} viewerRole={role} isSelf={m.id === user.id} />
                  </div>
                </li>
              ))}
            </ul>
            <p className="text-xs opacity-60">
              Owners and admins invite people, manage channels and meetings, and can delete anyone&apos;s messages. Only the owner changes roles, transfers ownership or deletes the team.
            </p>
          </Section>

          {can.rename(role) && (
            <Section title="Team settings">
              <RenameTeamForm slug={slug} name={team.name} />
            </Section>
          )}

          {can.delete(role) && (
            <Section title="Delete team">
              <DeleteTeamForm slug={slug} name={team.name} />
            </Section>
          )}
        </div>
      </div>
    </>
  );
}
