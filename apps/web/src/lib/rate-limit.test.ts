import { afterEach, describe, expect, it } from "vitest";
import { hit, resetRateLimits, tooFast } from "./rate-limit";

const limits = { message: { max: 3, windowMs: 10_000 } };

afterEach(() => {
  resetRateLimits();
  delete process.env.RATE_LIMIT_SCALE;
});

describe("hit", () => {
  it("allows up to the limit, then refuses until the window moves on", () => {
    expect(hit("message", "u1", { now: 0, limits }).ok).toBe(true);
    expect(hit("message", "u1", { now: 1000, limits }).ok).toBe(true);
    expect(hit("message", "u1", { now: 2000, limits }).ok).toBe(true);
    const refused = hit("message", "u1", { now: 3000, limits });
    expect(refused).toEqual({ ok: false, retryAfterMs: 7000 });
    // The first use leaves the window at 10 s.
    expect(hit("message", "u1", { now: 10_000, limits }).ok).toBe(true);
  });

  it("counts each person separately", () => {
    for (let i = 0; i < 3; i++) hit("message", "u1", { now: i, limits });
    expect(hit("message", "u1", { now: 5, limits }).ok).toBe(false);
    expect(hit("message", "u2", { now: 5, limits }).ok).toBe(true);
  });

  it("charges a cost and refuses a batch that doesn't fit", () => {
    expect(hit("message", "u1", { now: 0, cost: 2, limits }).ok).toBe(true);
    expect(hit("message", "u1", { now: 1, cost: 2, limits }).ok).toBe(false);
    expect(hit("message", "u1", { now: 2, cost: 1, limits }).ok).toBe(true);
  });

  it("can be scaled up or turned off", () => {
    process.env.RATE_LIMIT_SCALE = "2";
    for (let i = 0; i < 6; i++) expect(hit("message", "u1", { now: i, limits }).ok).toBe(true);
    expect(hit("message", "u1", { now: 7, limits }).ok).toBe(false);
    process.env.RATE_LIMIT_SCALE = "0";
    expect(hit("message", "u1", { now: 8, limits }).ok).toBe(true);
  });
});

describe("tooFast", () => {
  it("says how long to wait", () => {
    expect(tooFast("sending messages", 4200)).toBe("You're sending messages too quickly. Try again in 5 seconds.");
    expect(tooFast("inviting people", 125_000)).toBe("You're inviting people too quickly. Try again in 3 minutes.");
  });
});
