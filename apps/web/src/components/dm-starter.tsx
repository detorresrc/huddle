import { startDm } from "@/app/channel-actions";

export function DmStarter({ slug, people }: { slug: string; people: { id: string; name: string }[] }) {
  if (people.length === 0) return null;
  return (
    <form action={startDm.bind(null, slug)} className="flex gap-2">
      <select name="userId" required defaultValue="" aria-label="Start a direct message" className="input flex-1">
        <option value="" disabled>New message…</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>{p.name}</option>
        ))}
      </select>
      <button className="btn-primary">Go</button>
    </form>
  );
}
