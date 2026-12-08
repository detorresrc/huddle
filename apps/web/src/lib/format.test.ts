import { describe, expect, it } from "vitest";
import { parseBlocks, parseInline, toPlainText } from "./format";

describe("parseInline", () => {
  it("leaves plain text alone", () => {
    expect(parseInline("hello world")).toEqual([{ t: "text", v: "hello world" }]);
  });

  it("parses bold, italic, strikethrough and code", () => {
    expect(parseInline("a **b** _c_ *d* ~~e~~ `f`")).toEqual([
      { t: "text", v: "a " },
      { t: "b", c: [{ t: "text", v: "b" }] },
      { t: "text", v: " " },
      { t: "i", c: [{ t: "text", v: "c" }] },
      { t: "text", v: " " },
      { t: "i", c: [{ t: "text", v: "d" }] },
      { t: "text", v: " " },
      { t: "s", c: [{ t: "text", v: "e" }] },
      { t: "text", v: " " },
      { t: "code", v: "f" },
    ]);
  });

  it("nests emphasis inside bold", () => {
    expect(parseInline("**very _big_ deal**")).toEqual([
      { t: "b", c: [{ t: "text", v: "very " }, { t: "i", c: [{ t: "text", v: "big" }] }, { t: "text", v: " deal" }] },
    ]);
  });

  it("does not format inside code", () => {
    expect(parseInline("`**not bold**`")).toEqual([{ t: "code", v: "**not bold**" }]);
  });

  it("keeps snake_case, maths and loose markers as typed", () => {
    expect(parseInline("my_var_name")).toEqual([{ t: "text", v: "my_var_name" }]);
    expect(parseInline("2*3*4")).toEqual([{ t: "text", v: "2*3*4" }]);
    expect(parseInline("** not bold **")).toEqual([{ t: "text", v: "** not bold **" }]);
    expect(parseInline("a * b")).toEqual([{ t: "text", v: "a * b" }]);
  });

  it("links http(s) URLs and meeting links, without trailing punctuation", () => {
    expect(parseInline("see https://example.com/a?b=1.")).toEqual([
      { t: "text", v: "see " },
      { t: "link", href: "https://example.com/a?b=1", v: "https://example.com/a?b=1" },
      { t: "text", v: "." },
    ]);
    expect(parseInline("(https://en.wikipedia.org/wiki/Foo_(bar))")).toEqual([
      { t: "text", v: "(" },
      { t: "link", href: "https://en.wikipedia.org/wiki/Foo_(bar)", v: "https://en.wikipedia.org/wiki/Foo_(bar)" },
      { t: "text", v: ")" },
    ]);
    const meeting = "/m/0b7c4f43-5a43-4b5e-9a9e-2b8f8f0e7c11";
    expect(parseInline(`join ${meeting}`)).toEqual([{ t: "text", v: "join " }, { t: "link", href: meeting, v: meeting }]);
  });

  it("does not link other schemes", () => {
    expect(parseInline("javascript:alert(1)")).toEqual([{ t: "text", v: "javascript:alert(1)" }]);
  });

  it("does not let underscores in a URL become italics", () => {
    expect(parseInline("https://x.io/a_b_c")).toEqual([{ t: "link", href: "https://x.io/a_b_c", v: "https://x.io/a_b_c" }]);
  });
});

describe("parseBlocks", () => {
  it("keeps line breaks inside a paragraph", () => {
    expect(parseBlocks("one\ntwo")).toEqual([{ type: "p", c: [{ t: "text", v: "one\ntwo" }] }]);
  });

  it("parses code blocks without formatting their contents", () => {
    expect(parseBlocks("before\n```js\nconst a = **1**;\n```\nafter")).toEqual([
      { type: "p", c: [{ t: "text", v: "before" }] },
      { type: "code", text: "const a = **1**;" },
      { type: "p", c: [{ t: "text", v: "after" }] },
    ]);
  });

  it("treats an unclosed fence as text", () => {
    expect(parseBlocks("```\nhello")).toEqual([{ type: "p", c: [{ t: "text", v: "```\nhello" }] }]);
  });

  it("parses quotes, bullet lists and numbered lists", () => {
    expect(parseBlocks("> quoted **text**\n- one\n- two\n3. three\n4. four")).toEqual([
      { type: "quote", blocks: [{ type: "p", c: [{ t: "text", v: "quoted " }, { t: "b", c: [{ t: "text", v: "text" }] }] }] },
      { type: "ul", items: [[{ t: "text", v: "one" }], [{ t: "text", v: "two" }]] },
      { type: "ol", start: 3, items: [[{ t: "text", v: "three" }], [{ t: "text", v: "four" }]] },
    ]);
  });

  it("drops blank lines between blocks", () => {
    expect(parseBlocks("\n\nhi\n\n")).toEqual([{ type: "p", c: [{ t: "text", v: "hi" }] }]);
  });
});

describe("toPlainText", () => {
  it("removes formatting marks", () => {
    expect(toPlainText("**Ship** it _today_\n- `npm test`\n> ok")).toBe("Ship it today\nnpm test\nok");
  });
});
