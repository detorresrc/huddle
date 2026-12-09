import { describe, expect, it } from "vitest";
import { firstLink, isPrivateAddress, parsePreview, previewableUrl } from "./link-preview-parse";

describe("firstLink", () => {
  it("finds the first link and drops trailing punctuation", () => {
    expect(firstLink("see https://example.com/a?b=1. and http://x.org")).toBe("https://example.com/a?b=1");
  });
  it("ignores links in code", () => {
    expect(firstLink("`https://code.example` then ```\nhttps://block.example\n``` https://real.example")).toBe("https://real.example");
    expect(firstLink("no links here")).toBeNull();
  });
});

describe("previewableUrl", () => {
  it("accepts ordinary web pages", () => {
    expect(previewableUrl("https://www.example.com/path#frag")).toBe("https://www.example.com/path");
  });
  it("refuses things that could reach the server's own network", () => {
    for (const u of [
      "http://127.0.0.1/",
      "http://10.0.0.5/",
      "http://[::1]/",
      "http://localhost/",
      "http://postgres:5432/",
      "http://web/",
      "http://router.local/",
      "https://example.com:8443/",
      "https://user:pw@example.com/",
      "ftp://example.com/",
      "javascript:alert(1)",
    ]) {
      expect(previewableUrl(u), u).toBeNull();
    }
  });
});

describe("isPrivateAddress", () => {
  it("blocks private, loopback, link-local and metadata ranges", () => {
    for (const a of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) {
      expect(isPrivateAddress(a), a).toBe(true);
    }
  });
  it("allows public addresses", () => {
    for (const a of ["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700::1111"]) expect(isPrivateAddress(a), a).toBe(false);
  });
});

describe("parsePreview", () => {
  const page = new URL("https://news.example.com/story");
  it("reads Open Graph tags", () => {
    const html = `<html><head><title>Fallback</title>
      <meta property="og:title" content="Big &amp; news">
      <meta property="og:description" content="What happened today">
      <meta property="og:image" content="/img/cover.jpg">
      <meta property="og:site_name" content="Example News"></head></html>`;
    expect(parsePreview(html, page)).toEqual({
      title: "Big & news",
      description: "What happened today",
      imageUrl: "https://news.example.com/img/cover.jpg",
      siteName: "Example News",
    });
  });
  it("falls back to <title> and the host name, and drops http images", () => {
    const html = `<title> Plain page </title><meta name="description" content="About us"><meta property="og:image" content="http://insecure.example/x.png">`;
    expect(parsePreview(html, page)).toEqual({ title: "Plain page", description: "About us", imageUrl: null, siteName: "news.example.com" });
  });
  it("returns null without a title", () => {
    expect(parsePreview("<html><body>hi</body></html>", page)).toBeNull();
  });
});
