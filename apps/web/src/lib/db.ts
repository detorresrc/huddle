import { createDb, type Db } from "@huddle/db";

// Reuse one connection pool across hot reloads in development.
const globalForDb = globalThis as unknown as { __db?: Db };

export const db = globalForDb.__db ?? createDb();
if (process.env.NODE_ENV !== "production") globalForDb.__db = db;
