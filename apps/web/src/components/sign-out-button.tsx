"use client";

import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { clearAllDrafts } from "@/lib/drafts";

export function SignOutButton({ className = "text-sm underline opacity-70 hover:opacity-100" }: { className?: string }) {
  const router = useRouter();
  return (
    <button
      className={className}
      onClick={async () => {
        await authClient.signOut();
        clearAllDrafts();
        router.push("/login");
        router.refresh();
      }}
    >
      Sign out
    </button>
  );
}
