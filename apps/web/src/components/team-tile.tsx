/** A team's initials on a gradient picked from its name, like a profile picture for teams. */
export function TeamTile({ name, size = 48 }: { name: string; size?: number }) {
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?";
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.34),
        borderRadius: Math.round(size * 0.25),
        background: `linear-gradient(135deg, hsl(${hue} 70% 55%), hsl(${(hue + 30) % 360} 65% 42%))`,
      }}
      className="flex shrink-0 items-center justify-center font-semibold text-white shadow-sm"
    >
      {initials}
    </span>
  );
}
