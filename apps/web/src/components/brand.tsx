import Link from "next/link";

/** The Huddle mark: two overlapping speech bubbles on an indigo tile. */
export function LogoMark({ size = 32, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={`shrink-0 ${className}`}>
      <defs>
        <linearGradient id="huddle-tile" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="1" stopColor="#4338ca" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="url(#huddle-tile)" />
      <path d="M8 10.5A3.5 3.5 0 0 1 11.5 7h7A3.5 3.5 0 0 1 22 10.5v4a3.5 3.5 0 0 1-3.5 3.5H13l-3.6 2.8a.6.6 0 0 1-1-.5V17A3.5 3.5 0 0 1 8 14.5z" fill="#fff" />
      <path
        d="M24 13.4a3.5 3.5 0 0 1 0 .1v4A3.5 3.5 0 0 1 20.5 21H16l2.9 2.3c.2.1.4.2.6.2h1.9l2.7 2.1a.6.6 0 0 0 1-.5v-2.2a3.5 3.5 0 0 0 1-2.4v-4a3.5 3.5 0 0 0-2.1-3.1z"
        fill="#c7d2fe"
      />
    </svg>
  );
}

/** Logo and wordmark, linking home. */
export function Brand({ href = "/teams", inverted = false }: { href?: string; inverted?: boolean }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2.5 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500" aria-label="Huddle home">
      <LogoMark />
      <span className={`text-lg font-semibold tracking-tight ${inverted ? "text-white" : ""}`}>Huddle</span>
    </Link>
  );
}
