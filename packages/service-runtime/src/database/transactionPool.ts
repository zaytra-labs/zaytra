import { createRequire } from "node:module";

// DrizzleDataSource uses instanceof to distinguish an existing pool from pool options.
// npm can install a different copy of pg under zaytra even when both versions are compatible.
// Use the adapter's constructor so it reuses the pool owned and instrumented by DatabaseModule.
const requireFromAdapter = createRequire(
  createRequire(import.meta.url).resolve("@dbos-inc/drizzle-datasource"),
);
export const TransactionPool = (requireFromAdapter("pg") as typeof import("pg")).Pool;
