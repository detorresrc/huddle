import { createDb, type Db } from "@huddle/db";

// Reuse one connection pool across hot reloads in development.
const globalForDb = globalThis as unknown as { __db?: Db };

function instance(): Db {
  return (globalForDb.__db ??= createDb());
}

/**
 * Connects on first use, so `next build` doesn't need DATABASE_URL.
 */
export const db = new Proxy({} as Db, {
  get(_target, prop) {
    const real = instance();
    const value = Reflect.get(real, prop, real);
    return typeof value === "function" ? value.bind(real) : value;
  },
});
