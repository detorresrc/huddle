import "server-only";
import { and, desc, eq, exists, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { channelMembers, channels, files, messages, user } from "@huddle/db";
import { db } from "./db";
import { escapeLike, searchTerms, toTsQuery } from "./search-query";

export const SEARCH_LIMIT = 50;

export type SearchHit = {
  id: string;
  channelId: string;
  channelName: string;
  channelType: "public" | "private" | "dm";
  authorId: string;
  authorName: string;
  authorImage: string | null;
  body: string;
  createdAt: Date;
  threadRootId: string | null;
  /** Names of attached files that matched the search. */
  fileNames: string[];
};

/**
 * Messages in a team that contain every search word, newest first, from channels the user can
 * read: public channels, plus private channels and conversations they are a member of.
 * A message also matches when one of its attached file names contains every word.
 */
export async function searchMessages(teamId: string, userId: string, q: string, channelId?: string) {
  const tsquery = toTsQuery(q);
  if (!tsquery) return { hits: [] as SearchHit[], limited: false };
  const terms = searchTerms(q);

  const fileNameMatches = and(...terms.map((t) => ilike(files.name, `%${escapeLike(t)}%`)));
  const readable = or(
    eq(channels.type, "public"),
    exists(
      db
        .select({ one: sql`1` })
        .from(channelMembers)
        .where(and(eq(channelMembers.channelId, channels.id), eq(channelMembers.userId, userId))),
    ),
  );

  const rows = await db
    .select({
      id: messages.id,
      channelId: messages.channelId,
      channelName: channels.name,
      channelType: channels.type,
      authorId: messages.authorId,
      authorName: user.name,
      authorImage: user.image,
      body: messages.body,
      createdAt: messages.createdAt,
      threadRootId: messages.threadRootId,
    })
    .from(messages)
    .innerJoin(channels, eq(channels.id, messages.channelId))
    .innerJoin(user, eq(user.id, messages.authorId))
    .where(
      and(
        eq(channels.teamId, teamId),
        channelId ? eq(channels.id, channelId) : undefined,
        readable,
        isNull(messages.deletedAt),
        or(
          sql`${messages.search} @@ to_tsquery('simple', ${tsquery})`,
          exists(db.select({ one: sql`1` }).from(files).where(and(eq(files.messageId, messages.id), fileNameMatches))),
        ),
      ),
    )
    .orderBy(desc(messages.createdAt))
    .limit(SEARCH_LIMIT + 1);

  const page = rows.slice(0, SEARCH_LIMIT);
  const fileRows = page.length
    ? await db
        .select({ messageId: files.messageId, name: files.name })
        .from(files)
        .where(and(inArray(files.messageId, page.map((r) => r.id)), fileNameMatches))
    : [];
  const namesByMessage = new Map<string, string[]>();
  for (const f of fileRows) if (f.messageId) namesByMessage.set(f.messageId, [...(namesByMessage.get(f.messageId) ?? []), f.name]);

  return {
    hits: page.map((r) => ({ ...r, fileNames: namesByMessage.get(r.id) ?? [] })) as SearchHit[],
    limited: rows.length > SEARCH_LIMIT,
  };
}
