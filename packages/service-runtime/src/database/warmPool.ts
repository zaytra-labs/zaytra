import type { Pool } from "pg";

/** Hold all connections at once: a sequential connect would reuse a single one. */
export async function warmPool(pool: Pool, minimum: number): Promise<void> {
  const results = await Promise.allSettled(Array.from({ length: minimum }, () => pool.connect()));
  for (const result of results) {
    if (result.status === "fulfilled") {
      result.value.release();
    }
  }
  const failure = results.find((result) => result.status === "rejected");
  if (failure?.status === "rejected") {
    throw failure.reason;
  }
}
