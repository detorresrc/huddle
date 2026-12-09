import { Brand } from "./brand";

const POINTS = [
  { title: "Channels and direct messages", text: "Threads, reactions, files and search, in one place." },
  { title: "Meetings that just work", text: "Video calls with screen sharing, scheduled or on the spot." },
  { title: "Your server, your data", text: "Self-hosted, invite-only, with two-factor sign-in." },
];

/**
 * Frame for sign-in, sign-up, password and invitation pages: a brand panel beside the form on
 * wide screens, and just the logo above the form on phones.
 */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 overflow-y-auto bg-surface">
      <aside className="relative hidden w-[44%] max-w-xl flex-col justify-between overflow-hidden bg-brand-900 p-10 text-white lg:flex">
        {/* Soft light from the top corner. */}
        <div aria-hidden="true" className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-brand-500/40 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 right-0 h-80 w-80 rounded-full bg-indigo-400/20 blur-3xl" />
        <div className="relative">
          <Brand href="/" inverted />
        </div>
        <div className="relative space-y-8">
          <h2 className="max-w-md text-3xl font-semibold leading-tight tracking-tight">
            Where your team talks, meets and gets things done.
          </h2>
          <ul className="space-y-5">
            {POINTS.map((p) => (
              <li key={p.title} className="flex gap-3">
                <span aria-hidden="true" className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/15">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </span>
                <span>
                  <span className="block font-medium">{p.title}</span>
                  <span className="block text-sm text-indigo-100/80">{p.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-indigo-100/60">Huddle · Team chat and video meetings</p>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col items-center justify-center px-5 py-10 sm:px-8">
        <div className="mb-8 lg:hidden">
          <Brand href="/" />
        </div>
        <div className="card flex w-full max-w-md justify-center px-6 py-8 sm:px-10 sm:py-10">{children}</div>
      </div>
    </main>
  );
}
