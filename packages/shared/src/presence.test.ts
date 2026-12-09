import { describe, expect, it } from "vitest";
import type { PersonStatus } from "./events";
import { chosenAvailability, isDoNotDisturb, outOfOfficeActive, presenceState } from "./presence";

const now = Date.parse("2026-03-02T10:00:00Z");
const status = (over: Partial<PersonStatus> = {}): PersonStatus => ({
  emoji: null,
  text: null,
  expiresAt: null,
  showWhenMessaged: false,
  availability: null,
  availabilityUntil: null,
  outOfOffice: null,
  ...over,
});

describe("presenceState", () => {
  it("is automatic without a choice: Available, Away when idle, Offline when no app is open", () => {
    expect(presenceState({ connected: true, idle: false, status: null }, now)).toBe("available");
    expect(presenceState({ connected: true, idle: true, status: null }, now)).toBe("away");
    expect(presenceState({ connected: false, idle: false, status: null }, now)).toBe("offline");
  });

  it("shows a chosen availability while connected, even when idle", () => {
    expect(presenceState({ connected: true, idle: true, status: status({ availability: "busy" }) }, now)).toBe("busy");
    expect(presenceState({ connected: true, idle: false, status: status({ availability: "dnd" }) }, now)).toBe("dnd");
    expect(presenceState({ connected: false, idle: false, status: status({ availability: "busy" }) }, now)).toBe("offline");
  });

  it("Appear offline hides someone who is connected", () => {
    expect(presenceState({ connected: true, idle: false, status: status({ availability: "offline" }) }, now)).toBe("offline");
  });

  it("a chosen availability resets at its time", () => {
    const s = status({ availability: "busy", availabilityUntil: "2026-03-02T09:59:00Z" });
    expect(chosenAvailability(s, now)).toBeNull();
    expect(presenceState({ connected: true, idle: false, status: s }, now)).toBe("available");
    expect(chosenAvailability({ ...s, availabilityUntil: "2026-03-02T11:00:00Z" }, now)).toBe("busy");
  });

  it("out of office comes first, even when offline", () => {
    const s = status({ availability: "busy", outOfOffice: { message: "Back Monday", start: null, end: null } });
    expect(presenceState({ connected: false, idle: false, status: s }, now)).toBe("ooo");
  });
});

describe("outOfOfficeActive", () => {
  const ooo = (start: string | null, end: string | null) => status({ outOfOffice: { message: "Away", start, end } });
  it("is on with no time period, and only inside one when set", () => {
    expect(outOfOfficeActive(ooo(null, null), now)).toBe(true);
    expect(outOfOfficeActive(ooo("2026-03-02T09:00:00Z", "2026-03-03T09:00:00Z"), now)).toBe(true);
    expect(outOfOfficeActive(ooo("2026-03-02T11:00:00Z", null), now)).toBe(false); // not started
    expect(outOfOfficeActive(ooo(null, "2026-03-02T10:00:00Z"), now)).toBe(false); // ended
    expect(outOfOfficeActive(status(), now)).toBe(false);
  });
});

describe("isDoNotDisturb", () => {
  it("follows the chosen availability and its reset time", () => {
    expect(isDoNotDisturb(status({ availability: "dnd" }), now)).toBe(true);
    expect(isDoNotDisturb(status({ availability: "dnd", availabilityUntil: "2026-03-02T09:00:00Z" }), now)).toBe(false);
    expect(isDoNotDisturb(status({ availability: "busy" }), now)).toBe(false);
  });
});
