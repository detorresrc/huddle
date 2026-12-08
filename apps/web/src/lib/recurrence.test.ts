import { describe, expect, it } from "vitest";
import { isOccurrence, nextOccurrence, occurrencesBetween, type Series } from "./recurrence";

const series = (over: Partial<Series>): Series => ({
  startsAt: new Date("2026-03-02T09:00:00Z"), // a Monday
  endsAt: new Date("2026-03-02T09:30:00Z"),
  recurrence: null,
  recurrenceUntil: null,
  timeZone: "UTC",
  skippedOccurrences: [],
  ...over,
});

const iso = (dates: Date[]) => dates.map((d) => d.toISOString());

describe("occurrencesBetween", () => {
  it("returns a one-off meeting only inside the range", () => {
    const s = series({});
    expect(occurrencesBetween(s, new Date("2026-03-01"), new Date("2026-03-03"))).toHaveLength(1);
    expect(occurrencesBetween(s, new Date("2026-03-03"), new Date("2026-03-04"))).toHaveLength(0);
  });

  it("skips weekends for weekday series", () => {
    const s = series({ recurrence: "weekdays" });
    const days = occurrencesBetween(s, new Date("2026-03-02"), new Date("2026-03-10")).map((d) => d.getUTCDay());
    expect(days).toEqual([1, 2, 3, 4, 5, 1]);
  });

  it("keeps the local clock time across a daylight-saving change", () => {
    // New York moves clocks forward on 8 March 2026: 9:00 local is 14:00Z before, 13:00Z after.
    const s = series({ startsAt: new Date("2026-03-05T14:00:00Z"), recurrence: "daily", timeZone: "America/New_York" });
    expect(iso(occurrencesBetween(s, new Date("2026-03-07"), new Date("2026-03-09T23:00:00Z")))).toEqual([
      "2026-03-07T14:00:00.000Z",
      "2026-03-08T13:00:00.000Z",
      "2026-03-09T13:00:00.000Z",
    ]);
  });

  it("stops at the end date and leaves out cancelled occurrences", () => {
    const s = series({
      recurrence: "weekly",
      recurrenceUntil: new Date("2026-03-23T23:59:59Z"),
      skippedOccurrences: ["2026-03-09T09:00:00.000Z"],
    });
    expect(iso(occurrencesBetween(s, new Date("2026-01-01"), new Date("2027-01-01")))).toEqual([
      "2026-03-02T09:00:00.000Z",
      "2026-03-16T09:00:00.000Z",
      "2026-03-23T09:00:00.000Z",
    ]);
  });

  it("repeats monthly on the same day", () => {
    const s = series({ recurrence: "monthly" });
    expect(iso(occurrencesBetween(s, new Date("2026-03-01"), new Date("2026-06-01")))).toEqual([
      "2026-03-02T09:00:00.000Z",
      "2026-04-02T09:00:00.000Z",
      "2026-05-02T09:00:00.000Z",
    ]);
  });
});

describe("nextOccurrence / isOccurrence", () => {
  it("finds the next biweekly occurrence", () => {
    const s = series({ recurrence: "biweekly" });
    expect(nextOccurrence(s, new Date("2026-03-03"))?.toISOString()).toBe("2026-03-16T09:00:00.000Z");
  });

  it("knows real and cancelled occurrences", () => {
    const s = series({ recurrence: "daily", skippedOccurrences: ["2026-03-03T09:00:00.000Z"] });
    expect(isOccurrence(s, new Date("2026-03-04T09:00:00Z"))).toBe(true);
    expect(isOccurrence(s, new Date("2026-03-03T09:00:00Z"))).toBe(false);
    expect(isOccurrence(s, new Date("2026-03-04T10:00:00Z"))).toBe(false);
  });
});
