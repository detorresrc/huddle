/**
 * Emoji offered for reactions and in the composer, with names for search and screen readers.
 * Reactions are checked against this list on the server.
 */

export type EmojiEntry = { e: string; name: string };
export type EmojiCategory = { label: string; emoji: EmojiEntry[] };

const list = (pairs: string) =>
  pairs
    .trim()
    .split("\n")
    .map((line) => {
      const [e, ...name] = line.trim().split(" ");
      return { e, name: name.join(" ") };
    });

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    label: "Reactions",
    emoji: list(`
      👍 thumbs up
      👎 thumbs down
      ❤️ red heart
      😂 tears of joy
      🎉 party
      👀 eyes
      🙏 thank you
      🔥 fire
      ✅ done
      ❌ no
      💯 hundred
      👏 clapping
      🙌 raised hands
      🤝 handshake
      💪 strong
      🚀 rocket
    `),
  },
  {
    label: "Smileys",
    emoji: list(`
      😀 grinning
      😄 smiling
      😁 beaming
      😅 sweat smile
      🤣 rolling on the floor laughing
      🙂 slight smile
      😉 wink
      😊 blush
      😍 heart eyes
      🥰 smiling with hearts
      😘 kiss
      😎 cool
      🤓 nerd
      🤔 thinking
      🤨 raised eyebrow
      😐 neutral
      🙄 eye roll
      😬 grimace
      😴 sleeping
      😷 mask
      🤒 sick
      🤯 mind blown
      🥳 celebrating
      😢 crying
      😭 sobbing
      😱 screaming
      😡 angry
      🤗 hug
      🤫 shush
      🫡 salute
    `),
  },
  {
    label: "Gestures",
    emoji: list(`
      👋 wave
      👌 ok
      ✌️ victory
      🤞 fingers crossed
      👉 pointing right
      👆 pointing up
      ☝️ index up
      🫶 heart hands
      🤷 shrug
      🙋 raising hand
      🙇 bowing
      💁 tipping hand
    `),
  },
  {
    label: "Objects",
    emoji: list(`
      ⭐ star
      ✨ sparkles
      💡 idea
      📌 pin
      📎 paperclip
      📅 calendar
      ⏰ alarm clock
      ☕ coffee
      🍕 pizza
      🎂 birthday cake
      🎁 gift
      🏆 trophy
      🐛 bug
      🛠️ tools
      🔒 lock
      📈 chart up
      📉 chart down
      📝 memo
      💬 speech bubble
      🌴 palm tree
      🏠 house
      🚗 car
      ✈️ airplane
    `),
  },
  {
    label: "Symbols",
    emoji: list(`
      ⚠️ warning
      ❓ question
      ❗ exclamation
      ➕ plus
      ➖ minus
      🔴 red circle
      🟡 yellow circle
      🟢 green circle
      🔵 blue circle
      💙 blue heart
      💚 green heart
      💛 yellow heart
      🖤 black heart
    `),
  },
].map((c) => ({ ...c, emoji: c.emoji.filter((x, i, all) => all.findIndex((y) => y.e === x.e) === i) }));

const ALL = new Map<string, string>();
for (const c of EMOJI_CATEGORIES) for (const x of c.emoji) if (!ALL.has(x.e)) ALL.set(x.e, x.name);

/** Every emoji people can react with. */
export const REACTION_EMOJI_SET: ReadonlySet<string> = new Set(ALL.keys());

export const emojiName = (e: string) => ALL.get(e) ?? "emoji";

/** Emoji whose name contains every word of the query. */
export function searchEmoji(query: string): EmojiEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return [...ALL].filter(([, name]) => words.every((w) => name.includes(w))).map(([e, name]) => ({ e, name }));
}

/** Suggested status presets: emoji, text and how long it lasts by default. */
export const STATUS_PRESETS = [
  { emoji: "📅", text: "In a meeting", clear: "1h" },
  { emoji: "🚗", text: "Commuting", clear: "30m" },
  { emoji: "🤒", text: "Out sick", clear: "today" },
  { emoji: "🌴", text: "On holiday", clear: "never" },
  { emoji: "🏠", text: "Working from home", clear: "today" },
] as const;
