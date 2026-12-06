import "server-only";

/** The public origin of the app (from BETTER_AUTH_URL), used to build shareable links. */
export function appUrl() {
  return (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");
}
