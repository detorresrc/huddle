/** A round profile picture, or the person's initials on a colour picked from their name. */
export function Avatar({ name, image, size = 32 }: { name: string; image?: string | null; size?: number }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.4) };
  if (image) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={image} alt="" style={style} className="shrink-0 rounded-full object-cover" />;
  }
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?";
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span
      aria-hidden="true"
      style={{ ...style, backgroundColor: `hsl(${hash % 360} 55% 45%)` }}
      className="inline-flex shrink-0 select-none items-center justify-center rounded-full font-medium text-white"
    >
      {initials}
    </span>
  );
}
