import { describe, expect, it } from "vitest";
import { formatDuration, freePercent, Tracker } from "./state";

const down = (name: string, detail = "no answer") => ({ name, ok: false, detail });
const up = (name: string) => ({ name, ok: true, detail: "ok" });

describe("Tracker", () => {
  it("reports a problem only after two failures in a row", () => {
    const t = new Tracker(2);
    expect(t.update([down("web")], 0)).toEqual([]);
    expect(t.update([down("web")], 60_000)).toEqual([{ kind: "down", name: "web", detail: "no answer", since: 0 }]);
    expect(t.update([down("web")], 120_000)).toEqual([]); // no repeat while still down
    expect(t.down()).toEqual(["web"]);
  });

  it("ignores a single blip", () => {
    const t = new Tracker(2);
    t.update([down("web")], 0);
    expect(t.update([up("web")], 60_000)).toEqual([]);
    expect(t.update([down("web")], 120_000)).toEqual([]);
  });

  it("reports recovery with how long it was down", () => {
    const t = new Tracker(2);
    t.update([down("realtime")], 0);
    t.update([down("realtime")], 60_000);
    expect(t.update([up("realtime")], 300_000)).toEqual([{ kind: "recovered", name: "realtime", detail: "ok", downForMs: 300_000 }]);
    expect(t.down()).toEqual([]);
  });

  it("skips checks that couldn't run", () => {
    const t = new Tracker(1);
    t.update([down("database")], 0);
    expect(t.update([{ name: "database", ok: null, detail: "web is down" }], 60_000)).toEqual([]);
    expect(t.down()).toEqual(["database"]);
  });

  it("does not report recovery for something that was never down", () => {
    const t = new Tracker(2);
    expect(t.update([up("web"), up("livekit")], 0)).toEqual([]);
  });
});

describe("helpers", () => {
  it("formats durations", () => {
    expect(formatDuration(20_000)).toBe("1 minute");
    expect(formatDuration(5 * 60_000)).toBe("5 minutes");
    expect(formatDuration(61 * 60_000)).toBe("1 hour 1 minute");
    expect(formatDuration(120 * 60_000)).toBe("2 hours");
  });

  it("computes free disk space", () => {
    expect(freePercent({ bavail: 25n, blocks: 100n })).toBe(25);
    expect(freePercent({ bavail: 0, blocks: 0 })).toBe(100);
  });
});
