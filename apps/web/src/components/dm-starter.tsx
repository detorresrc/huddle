import { startDm } from "@/app/channel-actions";
import { StatusDot } from "./presence-provider";

/** Start a conversation with one person (direct message) or several (group conversation). */
export function DmStarter({ slug, people }: { slug: string; people: { id: string; name: string }[] }) {
  if (people.length === 0) return null;
  return (
    <details className="rounded-lg border border-black/10 text-sm dark:border-white/15">
      <summary className="cursor-pointer select-none px-3 py-2">New conversation</summary>
      <form action={startDm.bind(null, slug)} className="space-y-2 border-t border-black/10 p-2 dark:border-white/15">
        <fieldset>
          <legend className="sr-only">Choose people</legend>
          <ul className="max-h-40 space-y-1 overflow-y-auto">
            {people.map((p) => (
              <li key={p.id}>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="userId" value={p.id} /> <StatusDot userId={p.id} /> {p.name}
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        <p className="text-xs opacity-60">Pick one person for a direct message, or several for a group (up to 8).</p>
        <button className="btn-primary w-full py-1">Start conversation</button>
      </form>
    </details>
  );
}
