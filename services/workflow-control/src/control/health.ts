import { getCache } from "@zaytra/cache";
import type { ServiceBroker } from "@zaytra/service-runtime";
import { sql } from "drizzle-orm";
import type { Database } from "../infrastructure/db/database.js";

type State = "HEALTHY" | "UNAVAILABLE" | "DISABLED";
async function probe(dependency: string, run: () => Promise<boolean | null>) {
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let state: State;
  try {
    const ok = await Promise.race([
      run(),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), 2500);
      }),
    ]);
    if (ok === null) {
      state = "DISABLED";
    } else {
      state = ok ? "HEALTHY" : "UNAVAILABLE";
    }
  } catch {
    state = "UNAVAILABLE";
  } finally {
    clearTimeout(timer);
  }
  return {
    dependency,
    state,
    observedAt: new Date().toISOString(),
    latencyMs: Date.now() - started,
  };
}

// Each probe uses the deployed client. No connection string, bucket name,
// access-bearing diagnostic or raw network response is returned to Ops.
export function dependencyHealth(db: Database, broker: Pick<ServiceBroker, "call">) {
  return Promise.all([
    probe("PostgreSQL (workflows)", async () => {
      await db.execute(sql`SELECT FROM workflow_control.application LIMIT 1`);
      return true;
    }),
    probe("Redis (cache)", async () => {
      const cache = getCache();
      if (cache.options.mode === "off") {
        return null;
      }
      return (await cache.values.ping?.()) === true;
    }),
    probe("S3 (Media)", () => broker.call<boolean>("media.storageHealth", {})),
  ]);
}
