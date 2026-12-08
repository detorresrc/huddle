import { describe, expect, it } from "vitest";
import { createTicket, verifyTicket } from "./ticket";

const user = { id: "u1", name: "Alice" };
const now = Date.parse("2026-01-01T00:00:00Z");

describe("realtime tickets", () => {
  it("verifies a fresh ticket", () => {
    const t = createTicket(user, "secret", now);
    expect(verifyTicket(t, "secret", now)).toMatchObject({ uid: "u1", name: "Alice" });
  });

  it("rejects a wrong secret, an expired ticket and tampering", () => {
    const t = createTicket(user, "secret", now);
    expect(verifyTicket(t, "other", now)).toBeNull();
    expect(verifyTicket(t, "secret", now + 61_000)).toBeNull();
    const [body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ uid: "admin", name: "x", exp: 9e9 })).toString("base64url");
    expect(verifyTicket(`${forged}.${sig}`, "secret", now)).toBeNull();
    expect(verifyTicket(`${body}.${sig}.extra`, "secret", now)).toBeNull();
    expect(verifyTicket("garbage", "secret", now)).toBeNull();
  });
});
