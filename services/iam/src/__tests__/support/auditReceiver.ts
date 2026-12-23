import { globSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { Pool } from "pg";
import type { BrokerCallOptions } from "@zaytra/service-runtime";
import { authorizeProbe, iamSecurityInput } from "../../../../audit/src/domain/IamSecurity.js";
import { createSecurityStore } from "../../../../audit/src/infrastructure/db/database.js";
import {
  assertIamSecurityReady,
  recordIamSecurity,
} from "../../../../audit/src/repositories/IamSecurity.js";

const migrations = new WeakMap<Pool, Promise<void>>();
async function migrate(pool: Pool) {
  const files = globSync("../audit/migrations/domains/*/*.sql").toSorted();
  for (const file of files) {
    await pool.query((await readFile(file, "utf8")).split(/^-- Down Migration/m)[0]!);
  }
}

// Only the transport is substituted. Run Audit's real caller checks, parsing,
// transaction, attempt matching and receipt logic against the isolated database.
export async function auditReceiver(pool: Pool) {
  if (!migrations.has(pool)) {
    migrations.set(pool, migrate(pool));
  }
  await migrations.get(pool);
  const store = createSecurityStore(pool);
  const context = { caller: { service: "iam", kind: "action" } } as const;
  const instanceId = "test";
  return {
    close: () => store.pool.end(),
    async call<TResult>(
      name: string,
      input?: unknown,
      options?: BrokerCallOptions,
    ): Promise<TResult> {
      if (name === "audit.iamSecurityReady") {
        authorizeProbe(input, context, instanceId);
        return (await assertIamSecurityReady(store.db, instanceId, options?.deadline)) as TResult;
      }
      if (name !== "audit.recordIamSecurity") {
        throw new Error("Unexpected broker call");
      }
      const event = iamSecurityInput(input, context, instanceId);
      return (await recordIamSecurity(store.db, instanceId, event, options?.deadline)) as TResult;
    },
  };
}
