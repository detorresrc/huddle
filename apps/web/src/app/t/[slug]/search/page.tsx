import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { ChannelIcon, FileIcon } from "@/components/icons";
import { LocalTime } from "@/components/local-time";
import { listArchivedChannels, listDms, listSidebarChannels } from "@/lib/channels";
import { toPlainText } from "@/lib/format";
import { searchMessages, SEARCH_LIMIT } from "@/lib/search";
import { highlightParts, MAX_QUERY_LENGTH, searchTerms, snippet } from "@/lib/search-query";
import { hit, tooFast } from "@/lib/rate-limit";
import { getMembership, requireUser } from "@/lib/session";

function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  return highlightParts(text, terms).map((p, i) =>
    p.hit ? (
      <mark key={i} className="rounded-sm bg-amber-300/60 px-0.5 text-inherit dark:bg-amber-500/40">{p.text}</mark>
    ) : (
      <span key={i}>{p.text}</span>
    ),
  );
}

export default async function SearchPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ q?: string | string[]; c?: string | string[] }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const q = (typeof sp.q === "string" ? sp.q : "").slice(0, MAX_QUERY_LENGTH);
  const user = await requireUser();
  const membership = await getMembership(user.id, slug);
  if (!membership) notFound();
  const teamId = membership.team.id;

  const [open, archived, dms] = await Promise.all([
    listSidebarChannels(teamId, user.id),
    listArchivedChannels(teamId, user.id),
    listDms(teamId, user.id),
  ]);
  const scopes = [
    ...open.map((c) => ({ id: c.id, label: `#${c.name}` })),
    ...archived.map((c) => ({ id: c.id, label: `#${c.name} (archived)` })),
    ...dms.map((d) => ({ id: d.id, label: d.partnerName })),
  ];
  // Only channels the user can see are offered; anything else in the URL is ignored.
  const scope = typeof sp.c === "string" && scopes.some((s) => s.id === sp.c) ? sp.c : undefined;
  const dmNames = new Map(dms.map((d) => [d.id, d.partnerName]));

  const terms = searchTerms(q);
  const allowed = terms.length ? hit("search", user.id) : { ok: true as const };
  const { hits, limited } =
    terms.length && allowed.ok ? await searchMessages(teamId, user.id, q, scope) : { hits: [], limited: false };

  return (
    <>
      <header className="border-b border-black/10 px-3 py-2 sm:px-4 sm:py-3 dark:border-white/15">
        <h1 className="font-semibold">Search</h1>
      </header>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <form role="search" action={`/t/${slug}/search`} className="flex flex-col gap-2 border-b border-black/10 p-3 sm:flex-row dark:border-white/15">
          <input
            type="search"
            name="q"
            defaultValue={q}
            maxLength={MAX_QUERY_LENGTH}
            placeholder="Search messages and files"
            aria-label="Search messages and files"
            autoFocus={!q}
            className="input sm:flex-1"
          />
          <div className="flex gap-2">
            <select name="c" defaultValue={scope ?? ""} aria-label="Where to search" className="input min-w-0 flex-1 sm:w-48 sm:flex-none">
              <option value="">All channels</option>
              {scopes.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
            <button className="btn-primary">Search</button>
          </div>
        </form>

        {!allowed.ok ? (
          <p role="alert" className="p-6 text-center text-sm">{tooFast("searching", allowed.retryAfterMs)}</p>
        ) : !q ? (
          <p className="p-6 text-center text-sm opacity-60">Find messages by words they contain, or files by name.</p>
        ) : terms.length === 0 ? (
          <p className="p-6 text-center text-sm opacity-60">Type a word to search for.</p>
        ) : hits.length === 0 ? (
          <p className="p-6 text-center text-sm opacity-60" role="status">No messages match “{q}”.</p>
        ) : (
          <>
            <p className="px-4 pt-3 text-xs opacity-60" role="status">
              {limited ? `Showing the ${SEARCH_LIMIT} newest matches. Add words to narrow it down.` : `${hits.length} ${hits.length === 1 ? "match" : "matches"}`}
            </p>
            <ul aria-label="Search results" className="space-y-1 p-2">
              {hits.map((h) => {
                const where = h.channelType === "dm" ? (dmNames.get(h.channelId) ?? "Direct message") : h.channelName;
                const text = snippet(toPlainText(h.body), terms);
                return (
                  <li key={h.id}>
                    <Link href={`/t/${slug}/c/${h.channelId}?m=${h.id}`} className="flex gap-3 rounded-lg px-3 py-2 hover:bg-black/5 dark:hover:bg-white/10">
                      <Avatar name={h.authorName} image={h.authorImage} size={32} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                          <span className="font-medium">{h.authorName}</span>
                          <span className="flex items-center gap-1 text-xs opacity-60">
                            {h.channelType !== "dm" && <ChannelIcon type={h.channelType} size={12} />}
                            {where}
                            {h.threadRootId && " · in a thread"}
                          </span>
                          <span className="text-xs opacity-50">
                            <LocalTime iso={h.createdAt.toISOString()} options={{ month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }} />
                          </span>
                        </div>
                        {text && (
                          <p className="break-words text-sm">
                            <Highlighted text={text} terms={terms} />
                          </p>
                        )}
                        {h.fileNames.map((name) => (
                          <p key={name} className="mt-0.5 flex items-center gap-1 text-xs opacity-80">
                            <FileIcon size={12} />
                            <span className="truncate"><Highlighted text={name} terms={terms} /></span>
                          </p>
                        ))}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </>
  );
}
