import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  CommandResults,
  TransactionManager,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { contend, isolatedPostgres, postgresTestUrl } from "./postgres.js";

export function commandResultSuite(service: "apps" | "notifications", operation: string) {
  const integration = postgresTestUrl ? describe : describe.skip;
  integration(service + " command execution", () => {
    let db: Awaited<ReturnType<typeof isolatedPostgres>>;
    beforeAll(async () => {
      db = await isolatedPostgres(service);
    }, 30000);
    afterAll(async () => {
      await db?.close();
    });
    it.each([false, true])(
      "reuses committed outcomes and retries a rollback, rollback=%s",
      async (rollback) => {
        const tx = TransactionManager.forService(service, drizzle(db.pool) as NodePgDatabase);
        const store = new CommandResults(service, tx);
        const command = {
          commandId: randomUUID(),
          requestHash: randomUUID(),
        } as WorkflowExecutionContext;
        const at = new Date();
        const result = await contend(
          db.pool,
          tx,
          () => store.once(command, operation, async () => ({ at, source: "first" })),
          () => store.once(command, operation, async () => ({ at, source: "second" })),
          rollback,
        );
        expect(result).toEqual({ at, source: rollback ? "second" : "first" });
        expect((await store.read(command, operation))?.value).toEqual(result);
        await expect(
          tx.run(() =>
            store.once({ ...command, requestHash: randomUUID() }, "effect:other", async () => true),
          ),
        ).rejects.toThrow();
        await expect(
          store.read({ ...command, requestHash: randomUUID() }, "effect:other"),
        ).rejects.toThrow();
        expect(await store.read(command, "effect:other")).toBeUndefined();
      },
      15000,
    );
  });
}
