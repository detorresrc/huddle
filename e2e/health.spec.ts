import { expect, test } from "./helpers";

test("health check reports each service and keeps error details internal", async ({ request }) => {
  const publicRes = await request.get("/api/health");
  const body = await publicRes.json();
  expect(body.checks.database).toBe("ok");
  expect(body.checks.realtime).toBe("ok");
  // LiveKit isn't running in the test setup, so the overall status is degraded (503).
  expect(publicRes.status()).toBe(body.checks.livekit === "ok" ? 200 : 503);
  expect(body).not.toHaveProperty("errors");
  expect(publicRes.headers()["cache-control"]).toContain("no-store");

  const wrong = await (await request.get("/api/health", { headers: { authorization: "Bearer nope" } })).json();
  expect(wrong).not.toHaveProperty("errors");

  // The monitor sends the internal secret and gets recent server error counts.
  const internal = await (await request.get("/api/health", { headers: { authorization: "Bearer e2e-realtime-secret" } })).json();
  expect(internal.errors).toMatchObject({ windowMinutes: 15, count: expect.any(Number) });
});
