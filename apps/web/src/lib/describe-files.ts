/** Short descriptions of attachments for previews and notifications. */

/** "📷 Photo", "📷 3 photos", "🎤 Voice message (0:12)", or the file names. */
export function describeAttachments(files: { name: string; mimeType: string; durationMs?: number | null }[]) {
  const photos = files.filter((f) => f.mimeType.startsWith("image/")).length;
  const voice = files.find((f) => f.mimeType.startsWith("audio/") && f.durationMs);
  if (voice && files.length === 1) {
    const s = Math.round(voice.durationMs! / 1000);
    return `🎤 Voice message (${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")})`;
  }
  if (photos === files.length) return photos === 1 ? "📷 Photo" : `📷 ${photos} photos`;
  return `Sent ${files.length === 1 ? "a file" : "files"}: ${files.map((f) => f.name).join(", ")}`.slice(0, 140);
}

