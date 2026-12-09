import Link from "next/link";
import { Avatar } from "./avatar";
import { Brand } from "./brand";
import { SignOutButton } from "./sign-out-button";

/** Top bar for pages outside a team (teams, profile): logo, your account, sign out. */
export function AppHeader({ user }: { user: { name: string; email: string; image?: string | null } }) {
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
        <Brand />
        <div className="flex min-w-0 items-center gap-1 sm:gap-3">
          <Link
            href="/profile"
            title="Your profile"
            className="flex min-w-0 items-center gap-2.5 rounded-full py-1 pl-1 pr-3 text-sm hover:bg-black/[0.04] dark:hover:bg-white/5"
          >
            <Avatar name={user.name} image={user.image} size={32} />
            <span className="hidden min-w-0 flex-col leading-tight sm:flex">
              <span className="truncate font-medium">{user.name}</span>
              <span className="truncate text-xs text-muted">{user.email}</span>
            </span>
          </Link>
          <span aria-hidden="true" className="hidden h-6 w-px bg-line sm:block" />
          <SignOutButton className="rounded-lg px-3 py-1.5 text-sm text-muted hover:bg-black/[0.04] hover:text-foreground dark:hover:bg-white/5" />
        </div>
      </div>
    </header>
  );
}
