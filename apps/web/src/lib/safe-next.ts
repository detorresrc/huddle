/** Only allow same-site relative paths, to avoid open redirects. */
export function safeNext(value: string | string[] | undefined, fallback = "/teams") {
  const v = Array.isArray(value) ? value[0] : value;
  if (!v || !v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\")) return fallback;
  return v;
}
