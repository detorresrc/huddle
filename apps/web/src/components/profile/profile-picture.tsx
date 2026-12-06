"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Avatar } from "../avatar";

export function ProfilePicture({ name, image }: { name: string; image: string | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function upload(file: File) {
    setError(undefined);
    if (file.size > 2 * 1024 * 1024) {
      setError("The picture is larger than 2 MB");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/profile/avatar", { method: "POST", headers: { "content-type": file.type || "application/octet-stream" }, body: file });
    setBusy(false);
    if (!res.ok) setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Upload failed");
    else router.refresh();
  }

  async function remove() {
    setBusy(true);
    await fetch("/api/profile/avatar", { method: "DELETE" });
    setBusy(false);
    router.refresh();
  }

  return (
    <div className="flex items-center gap-4">
      <Avatar name={name} image={image} size={72} />
      <div className="space-y-2">
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={() => input.current?.click()} className="btn-primary">
            {busy ? "Saving…" : image ? "Change picture" : "Upload picture"}
          </button>
          {image && (
            <button type="button" disabled={busy} onClick={remove} className="rounded-lg border border-black/15 px-4 py-2 text-sm hover:bg-black/5 dark:border-white/20">
              Remove
            </button>
          )}
        </div>
        <p className="text-xs opacity-60">PNG, JPEG, GIF or WebP, up to 2 MB. Square pictures look best.</p>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        hidden
        aria-label="Profile picture file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void upload(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}
