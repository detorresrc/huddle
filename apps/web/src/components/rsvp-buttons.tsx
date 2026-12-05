"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { respondToMeeting } from "@/app/calendar-actions";

const OPTIONS = [
  { status: "accepted", label: "Accept" },
  { status: "tentative", label: "Maybe" },
  { status: "declined", label: "Decline" },
] as const;

export function RsvpButtons({ slug, meetingId, current }: { slug: string; meetingId: string; current: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div role="group" aria-label="Your response" className="flex gap-2">
      {OPTIONS.map((o) => (
        <button
          key={o.status}
          disabled={pending}
          aria-pressed={current === o.status}
          onClick={() =>
            start(async () => {
              await respondToMeeting(slug, meetingId, o.status);
              router.refresh();
            })
          }
          className={`rounded-lg border px-3 py-1 text-sm ${current === o.status ? "border-blue-600 bg-blue-600 text-white" : "border-black/15 hover:bg-black/5 dark:border-white/20 dark:hover:bg-white/10"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
