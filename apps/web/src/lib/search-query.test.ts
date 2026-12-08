import { describe, expect, it } from "vitest";
import { escapeLike, highlightParts, searchTerms, snippet, toTsQuery } from "./search-query";

describe("searchTerms / toTsQuery", () => {
  it("lowercases, dedupes and prefix-matches every word", () => {
    expect(searchTerms("Deploy the DEPLOY plan")).toEqual(["deploy", "the", "plan"]);
    expect(toTsQuery("Deploy plan")).toBe("deploy:* & plan:*");
  });

  it("strips tsquery syntax so input can't break the query", () => {
    expect(toTsQuery("a & b | !c :* (d) 'e'")).toBe("a:* & b:* & c:* & d:* & e:*");
    expect(toTsQuery("&|!()")).toBeNull();
    expect(toTsQuery("   ")).toBeNull();
  });

  it("keeps non-English letters", () => {
    expect(searchTerms("Kumusta ka, José?")).toEqual(["kumusta", "ka", "josé"]);
  });

  it("caps the number of words", () => {
    expect(searchTerms("a b c d e f g h i j")).toHaveLength(8);
  });
});

describe("escapeLike", () => {
  it("escapes LIKE wildcards", () => {
    expect(escapeLike("50%_off\\")).toBe("50\\%\\_off\\\\");
  });
});

describe("highlightParts", () => {
  it("marks whole words that start with a search word", () => {
    expect(highlightParts("Deploying the deploy-bot", ["deploy"])).toEqual([
      { text: "Deploying", hit: true },
      { text: " the ", hit: false },
      { text: "deploy", hit: true },
      { text: "-bot", hit: false },
    ]);
  });

  it("does not match in the middle of a word", () => {
    expect(highlightParts("redeploy", ["deploy"])).toEqual([{ text: "redeploy", hit: false }]);
  });

  it("treats regex characters in terms literally", () => {
    expect(highlightParts("a.b", ["a.b"])).toEqual([{ text: "a.b", hit: true }]);
    expect(highlightParts("axb", ["a.b"])).toEqual([{ text: "axb", hit: false }]);
  });
});

describe("snippet", () => {
  it("returns short text unchanged", () => {
    expect(snippet("  short   text ", ["short"])).toBe("short text");
  });

  it("centres long text on the first match", () => {
    const text = `${"lorem ".repeat(100)}needle ${"ipsum ".repeat(100)}`;
    const s = snippet(text, ["needle"], 100);
    expect(s).toContain("needle");
    expect(s.startsWith("…")).toBe(true);
    expect(s.endsWith("…")).toBe(true);
  });
});
