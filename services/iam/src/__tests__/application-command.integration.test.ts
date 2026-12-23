import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { auditReceiver } from "./support/auditReceiver.js";
import { BrokerApplicationAuthAuditAdapter } from "../infrastructure/audit/BrokerApplicationAuthAuditAdapter.js";
import * as schema from "../repositories/models/index.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as runtime from "@zaytra/service-runtime";
import { isolatedPostgres, postgresTestUrl } from "../../../../scripts/testing/postgres.js";
import { getContext, runWithContext, type ServiceContext } from "../context/index.js";
import type { ApplicationAuthAdminCommand } from "../services/ApplicationAuthAdminAuditPort.js";
import type { ApplicationUpdateWorkflowInput } from "../workflows/application-update/dto/index.js";
import type { Kernel } from "../kernel/Kernel.js";

const passthrough = () => () => {};
jest.unstable_mockModule("@zaytra/service-runtime", () => ({
  ...runtime,
  Workflow: passthrough,
  SideEffectStep: passthrough,
  ChildWorkflowStep: passthrough,
}));
jest.unstable_mockModule("../kernel/Kernel.js", () => ({ Kernel: class {} }));
jest.unstable_mockModule("../workflows/IamTransactionalStep.js", () => ({
  TransactionalStep: () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) => {
    const method = descriptor.value;
    descriptor.value = function (this: { transactionKernel: Kernel }, ...args: unknown[]) {
      return this.transactionKernel.repository.txManager.run(() => method.apply(this, args));
    };
  },
}));
const { ApplicationUpdateWorkflow } =
  await import("../workflows/application-update/ApplicationUpdateWorkflow.js");
const { ApplicationAuthAdminManagementError } =
  await import("../services/ApplicationAuthAdminManagementService.js");

const integration = postgresTestUrl ? describe : describe.skip;
integration("application configuration transactions", () => {
  let db: Awaited<ReturnType<typeof isolatedPostgres>>;
  let receiver: Awaited<ReturnType<typeof auditReceiver>>;
  let writer: BrokerApplicationAuthAuditAdapter;
  beforeAll(async () => {
    db = await isolatedPostgres("iam");
    receiver = await auditReceiver(db.pool);
    writer = new BrokerApplicationAuthAuditAdapter(receiver, drizzle(db.pool, { schema }), "test");
    await db.pool.query("create table public.operations(command text, position int)");
  }, 60000);
  afterAll(async () => {
    await receiver?.close();
    await db?.close();
  });
  function fixture() {
    const tx = runtime.TransactionManager.forService("iam", drizzle(db.pool) as NodePgDatabase);
    const registry = {
      commandId: randomUUID(),
      requestHash: randomUUID(),
    } as runtime.WorkflowExecutionContext;
    const scope = { organizationId: randomUUID(), applicationId: randomUUID() };
    const input = {
      ...scope,
      actor: { id: randomUUID(), requestId: randomUUID() },
      context: { requestTimestamp: Date.now() },
      operations: ["fields", "authentication", "webClientProvision"].map((type) => ({
        type,
        command: scope,
      })),
    } as unknown as ApplicationUpdateWorkflowInput;
    const audit = new Map<string, ApplicationAuthAdminCommand>();
    const append = jest.fn(async (record: ApplicationAuthAdminCommand) => {
      expect(tx.isInTransaction()).toBe(false);
      await writer.append(record);
      if (audit.has(record.recordId)) {
        expect(record).toEqual(audit.get(record.recordId));
      }
      audit.set(record.recordId, record);
    });
    const execute = jest.fn(async () => ({ clientSecret: "one-time-value" }));
    const kernel = {
      repository: { txManager: tx, commandResults: new runtime.CommandResults("iam", tx) },
      applicationAuthAdminAudit: { append },
      async runScript() {
        await tx
          .getConnection()
          .execute(
            sql`insert into public.operations values(${registry.commandId},${execute.mock.calls.length})`,
          );
        const result = await execute();
        getContext().deferredApplicationAdminSideEffects!.appliedDiff = { changedFields: ["name"] };
        return result;
      },
    };
    class TestWorkflow extends ApplicationUpdateWorkflow {
      apply() {
        return this.applyPlanItem(input, { positions: [0, 1, 2] }, registry);
      }
    }
    const workflow = new TestWorkflow(
      { serviceName: "iam", getWorkflowRegistry: () => ({}) } as unknown as runtime.ServiceBroker,
      kernel as unknown as Kernel,
    );
    const apply = () =>
      runWithContext(
        {
          loaders: {},
          deferredApplicationAdminSideEffects: { invalidations: [], statusChanges: [] },
        } as unknown as ServiceContext,
        () => workflow.apply(),
      );
    const rows = async () =>
      (
        await db.pool.query("select * from public.operations where command=$1", [
          registry.commandId,
        ])
      ).rows;
    return { apply, execute, audit, rows, registry, append };
  }
  it("SC-s7ag stops the group before a mutation when Audit is unavailable", async () => {
    const { apply, append, execute, rows } = fixture();
    append.mockRejectedValueOnce(new Error("Audit unavailable"));
    await expect(apply()).rejects.toThrow("Audit unavailable");
    expect(execute).not.toHaveBeenCalled();
    expect(await rows()).toEqual([]);
  });
  it("SC-s7ag SC-ar8c rolls back earlier writes, skips the suffix and audits a refusal only once", async () => {
    const { apply, execute, audit, rows } = fixture();
    execute
      .mockResolvedValueOnce({ clientSecret: "transient" })
      .mockRejectedValueOnce(new ApplicationAuthAdminManagementError("Refused", "INVALID_INPUT"));
    const result = await apply();
    expect([...result.values()].map((step) => step.result.errors[0]?.code)).toEqual([
      "BATCH_ROLLED_BACK",
      "INVALID_INPUT",
      "BATCH_SKIPPED",
    ]);
    // Without recorded changes, neither the command nor its replay can publish an invalidation.
    expect([...result.values()].every((step) => step.changes === null)).toBe(true);
    expect(await rows()).toEqual([]);
    expect(await apply()).toEqual(result);
    expect(execute).toHaveBeenCalledTimes(2);
    expect([...audit.values()].map((item) => item.reasonCategory)).toEqual([
      "started",
      "started",
      "started",
      "rolled_back",
      "invalid_input",
      "skipped",
    ]);
    expect(JSON.stringify([...audit.values()])).not.toContain("transient");
  });
  it("does not turn a storage failure into a durable rejection or store a one-time secret", async () => {
    const { apply, execute, rows, registry, audit } = fixture();
    execute.mockRejectedValueOnce(new Error("storage unavailable"));
    await expect(apply()).rejects.toThrow("storage unavailable");
    expect(await rows()).toEqual([]);
    expect((await apply()).get(2)?.result.clientSecret).toBe("one-time-value");
    expect((await apply()).get(2)?.result.clientSecret).toBeUndefined();
    expect(await rows()).toHaveLength(3);
    expect([...audit.values()].map((item) => item.outcome)).toEqual([
      "started",
      "started",
      "started",
      "success",
      "success",
      "success",
    ]);
    expect(JSON.stringify([...audit.values()])).not.toContain("one-time-value");
    const receipts = await db.pool.query(
      "select result from iam.command_result where command_id=$1 and operation='applicationUpdate:0'",
      [registry.commandId],
    );
    expect(receipts.rowCount).toBe(1);
    expect(JSON.stringify(receipts.rows)).not.toContain("one-time-value");
  });
});
