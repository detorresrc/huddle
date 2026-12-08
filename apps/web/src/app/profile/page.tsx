import Link from "next/link";
import { eq } from "drizzle-orm";
import { user as userTable, userPreferences } from "@huddle/db";
import { EmailForm } from "@/components/profile/email-form";
import { NameForm } from "@/components/profile/name-form";
import { NotificationForm } from "@/components/profile/notification-form";
import { QuietHoursForm } from "@/components/profile/quiet-hours-form";
import { PasswordForm } from "@/components/profile/password-form";
import { ProfilePicture } from "@/components/profile/profile-picture";
import { TwoFactorSettings } from "@/components/profile/two-factor-settings";
import { db } from "@/lib/db";
import { emailConfigured } from "@/lib/mailer";
import { formatClock } from "@/lib/quiet";
import { requireUser } from "@/lib/session";

const EMAIL_NOTICES: Record<string, string> = {
  changed: "Your email address was changed.",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 rounded-xl border border-black/10 p-5 dark:border-white/15">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ email?: string; error?: string }> }) {
  const me = await requireUser("/profile");
  const params = await searchParams;
  const [row] = await db
    .select({ twoFactorEnabled: userTable.twoFactorEnabled, emailVerified: userTable.emailVerified })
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

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Your profile</h1>
        <Link href="/teams" className="text-sm underline opacity-70">Back to your teams</Link>
      </header>
      {notice && <p role="status" className="rounded-lg bg-green-500/10 p-3 text-sm text-green-800 dark:text-green-300">{notice}</p>}
      {linkError && <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-400">{linkError}</p>}

      <Section title="Profile picture">
        <ProfilePicture name={me.name} image={me.image ?? null} />
      </Section>
      <Section title="Name">
        <NameForm name={me.name} />
      </Section>
      <Section title="Email">
        <EmailForm email={me.email} emailEnabled={emailConfigured()} />
      </Section>
      <Section title="Email notifications">
        <NotificationForm emailMentions={prefs?.emailMentions ?? true} emailEnabled={emailConfigured()} />
      </Section>
      <Section title="Quiet hours">
        <QuietHoursForm
          start={prefs?.quietStart != null ? formatClock(prefs.quietStart) : null}
          end={prefs?.quietEnd != null ? formatClock(prefs.quietEnd) : null}
          timeZone={prefs?.timeZone ?? null}
        />
      </Section>
      <Section title="Password">
        <PasswordForm />
      </Section>
      <Section title="Two-factor authentication">
        <TwoFactorSettings enabled={!!row?.twoFactorEnabled} />
      </Section>
    </main>
  );
}
