import Link from "next/link";
import { eq } from "drizzle-orm";
import { user as userTable, userPreferences } from "@huddle/db";
import { AppHeader } from "@/components/app-header";
import { Avatar } from "@/components/avatar";
import { EmailForm } from "@/components/profile/email-form";
import { NameForm } from "@/components/profile/name-form";
import { NotificationForm } from "@/components/profile/notification-form";
import { PasswordForm } from "@/components/profile/password-form";
import { ProfilePicture } from "@/components/profile/profile-picture";
import { QuietHoursForm } from "@/components/profile/quiet-hours-form";
import { TwoFactorSettings } from "@/components/profile/two-factor-settings";
import { db } from "@/lib/db";
import { emailConfigured } from "@/lib/mailer";
import { formatClock } from "@/lib/quiet";
import { requireUser } from "@/lib/session";

const EMAIL_NOTICES: Record<string, string> = {
  changed: "Your email address was changed.",
};

const GROUPS = [
  { id: "profile", label: "Profile", icon: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" },
  { id: "notifications", label: "Notifications", icon: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" },
  { id: "security", label: "Security", icon: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" },
];

function Icon({ d }: { d: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** One setting: what it is on the left, its controls on the right (stacked on small screens). */
function Setting({ title, description, children }: { title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="grid gap-4 px-5 py-6 sm:px-6 lg:grid-cols-3 lg:gap-8">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && <p className="text-sm text-muted">{description}</p>}
      </div>
      <div className="min-w-0 lg:col-span-2">{children}</div>
    </section>
  );
}

function Group({ id, title, description, children }: { id: string; title: string; description: string; children: React.ReactNode }) {
  return (
    <div id={id} className="scroll-mt-24 space-y-3">
      <div className="px-1">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        <p className="text-sm text-muted">{description}</p>
      </div>
      <div className="card divide-y divide-line overflow-hidden">{children}</div>
    </div>
  );
}

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ email?: string; error?: string }> }) {
  const me = await requireUser("/profile");
  const params = await searchParams;
  const [row] = await db
    .select({ twoFactorEnabled: userTable.twoFactorEnabled, createdAt: userTable.createdAt })
    .from(userTable)
    .where(eq(userTable.id, me.id))
    .limit(1);
  const [prefs] = await db
    .select({
      emailMentions: userPreferences.emailMentions,
      quietStart: userPreferences.quietStart,
      quietEnd: userPreferences.quietEnd,
      timeZone: userPreferences.timeZone,
    })
    .from(userPreferences)
    .where(eq(userPreferences.userId, me.id))
    .limit(1);

  const notice = params.email ? EMAIL_NOTICES[params.email] : undefined;
  const linkError = params.error ? "That confirmation link has expired or was already used. Request a new one below." : undefined;
  const twoFactor = !!row?.twoFactorEnabled;
  const mail = emailConfigured();

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-surface">
      <AppHeader user={me} />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        <div className="mb-8 space-y-3">
          <Link href="/teams" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5M11 18l-6-6 6-6" />
            </svg>
            Back to your teams
          </Link>
          <h1 className="text-3xl font-semibold tracking-tight">Your profile</h1>
        </div>

        <div className="grid gap-8 md:grid-cols-[12rem_1fr]">
          <nav aria-label="Settings sections" className="hidden md:block">
            <ul className="sticky top-24 space-y-1">
              {GROUPS.map((g) => (
                <li key={g.id}>
                  <a
                    href={`#${g.id}`}
                    className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-muted hover:bg-background hover:text-foreground"
                  >
                    <Icon d={g.icon} />
                    {g.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="min-w-0 space-y-10">
            {notice && <p role="status" className="rounded-xl border border-green-600/20 bg-green-500/10 p-4 text-sm text-green-800 dark:text-green-300">{notice}</p>}
            {linkError && <p role="alert" className="rounded-xl border border-red-600/20 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-400">{linkError}</p>}

            {/* Summary: who you are, at a glance. */}
            <div className="card relative overflow-hidden">
              <div aria-hidden="true" className="h-24 bg-gradient-to-r from-brand-600 via-brand-500 to-indigo-400" />
              <div className="flex flex-col gap-4 px-5 pb-6 sm:flex-row sm:items-end sm:px-6">
                <div className="-mt-10 w-fit shrink-0 rounded-full bg-background p-1 shadow-sm sm:-mt-12">
                  <Avatar name={me.name} image={me.image} size={88} />
                </div>
                <div className="min-w-0 flex-1 sm:pb-1">
                  <p className="truncate text-xl font-semibold">{me.name}</p>
                  <p className="truncate text-sm text-muted">{me.email}</p>
                </div>
                <div className="flex flex-wrap gap-2 sm:pb-1">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${twoFactor ? "bg-green-500/10 text-green-700 dark:text-green-400" : "bg-amber-500/10 text-amber-700 dark:text-amber-400"}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${twoFactor ? "bg-green-500" : "bg-amber-500"}`} />
                    {twoFactor ? "Two-factor on" : "Two-factor off"}
                  </span>
                  {row?.createdAt && (
                    <span className="rounded-full bg-surface px-2.5 py-1 text-xs text-muted">
                      Member since {row.createdAt.toLocaleDateString("en-US", { month: "short", year: "numeric" })}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <Group id="profile" title="Profile" description="How you appear to your teams.">
              <Setting title="Profile picture" description="Shown next to your messages and in the sidebar, only to people who share a team with you.">
                <ProfilePicture name={me.name} image={me.image ?? null} />
              </Setting>
              <Setting title="Name" description="Shown in messages, meetings and the sidebar.">
                <NameForm name={me.name} />
              </Setting>
              <Setting title="Email" description="Used to sign in and for notifications. Changing it sends a confirmation link to the new address.">
                <EmailForm email={me.email} emailEnabled={mail} />
              </Setting>
            </Group>

            <Group id="notifications" title="Notifications" description="Decide when Huddle gets your attention.">
              <Setting title="Email notifications" description="A reminder by email when something needs you.">
                <NotificationForm emailMentions={prefs?.emailMentions ?? true} emailEnabled={mail} />
              </Setting>
              <Setting title="Quiet hours" description="A daily window with no push notifications.">
                <QuietHoursForm
                  start={prefs?.quietStart != null ? formatClock(prefs.quietStart) : null}
                  end={prefs?.quietEnd != null ? formatClock(prefs.quietEnd) : null}
                  timeZone={prefs?.timeZone ?? null}
                />
              </Setting>
            </Group>

            <Group id="security" title="Security" description="Keep your account safe.">
              <Setting title="Password" description="Use at least 8 characters. You can sign out your other devices at the same time.">
                <PasswordForm />
              </Setting>
              <Setting title="Two-factor authentication" description="Ask for a code from an authenticator app when you sign in.">
                <TwoFactorSettings enabled={twoFactor} />
              </Setting>
            </Group>
          </div>
        </div>
      </main>
    </div>
  );
}
