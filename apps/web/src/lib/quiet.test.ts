import { describe, expect, it } from "vitest";
import { formatClock, inQuietHours, parseClock, shouldHoldPush } from "./quiet";

const prefs = { availability: null, availabilityUntil: null, quietStart: null, quietEnd: null, timeZone: null };

describe("inQuietHours", () => {
  it("is off when not set or start equals end", () => {
    expect(inQuietHours(prefs, new Date())).toBe(false);
    expect(inQuietHours({ quietStart: 600, quietEnd: 600, timeZone: "UTC" }, new Date())).toBe(false);
  });

  it("handles a daytime range", () => {
    const p = { quietStart: 12 * 60, quietEnd: 13 * 60, timeZone: "UTC" };
    expect(inQuietHours(p, new Date("2026-03-02T12:30:00Z"))).toBe(true);
    expect(inQuietHours(p, new Date("2026-03-02T13:00:00Z"))).toBe(false);
  });

  it("handles overnight ranges in the person's time zone", () => {
    // 22:00–07:00 in Manila (UTC+8).
    const p = { quietStart: 22 * 60, quietEnd: 7 * 60, timeZone: "Asia/Manila" };
    expect(inQuietHours(p, new Date("2026-03-02T15:00:00Z"))).toBe(true); // 23:00 local
    expect(inQuietHours(p, new Date("2026-03-02T22:30:00Z"))).toBe(true); // 06:30 local
    expect(inQuietHours(p, new Date("2026-03-02T23:30:00Z"))).toBe(false); // 07:30 local
    expect(inQuietHours(p, new Date("2026-03-02T05:00:00Z"))).toBe(false); // 13:00 local
  });

  it("falls back to UTC for an unknown zone", () => {
    const p = { quietStart: 0, quietEnd: 60, timeZone: "Not/AZone" };
    expect(inQuietHours(p, new Date("2026-03-02T00:30:00Z"))).toBe(true);
  });
});

describe("shouldHoldPush", () => {
  it("holds while Do not disturb is on, until it resets", () => {
    const now = new Date("2026-03-02T10:00:00Z");
    expect(shouldHoldPush({ ...prefs, availability: "dnd" }, now)).toBe(true);
    expect(shouldHoldPush({ ...prefs, availability: "dnd", availabilityUntil: new Date("2026-03-02T11:00:00Z") }, now)).toBe(true);
    expect(shouldHoldPush({ ...prefs, availability: "dnd", availabilityUntil: new Date("2026-03-02T09:00:00Z") }, now)).toBe(false);
    // Busy and the other availabilities still get notifications.
    expect(shouldHoldPush({ ...prefs, availability: "busy" }, now)).toBe(false);
  });
});

describe("clock helpers", () => {
  it("parses and formats HH:MM", () => {
    expect(parseClock("22:30")).toBe(1350);
    expect(parseClock("7:00")).toBeNull();
    expect(parseClock("24:00")).toBeNull();
    expect(formatClock(1350)).toBe("22:30");
    expect(formatClock(5)).toBe("00:05");
  });
});
