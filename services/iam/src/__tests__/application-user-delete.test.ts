import { beforeEach, expect, it, jest } from "@jest/globals";
import { randomUUID } from "node:crypto";
import * as runtime from "@zaytra/service-runtime";
import type { ApplicationAuthAdminCommand } from "../services/ApplicationAuthAdminAuditPort.js";
import { eventReply } from "./support/eventReply.js";

const passThrough = () => () => {};
jest.unstable_mockModule("@zaytra/service-runtime", () => ({
  ...runtime,
  retryDurableOperation: (work: () => Promise<unknown>) => work(),
  BrokerWorkflows: class {
    constructor(readonly broker: unknown) {}
  },
  Workflow: passThrough,
  createTransactionalStep: passThrough,
  ChildWorkflowStep: passThrough,
  SideEffectStep: passThrough,
}));
jest.unstable_mockModule("../kernel/Kernel.js", () => ({ Kernel: class {} }));
const { ApplicationUserDeleteWorkflow } =
  await import("../workflows/application-user-delete/ApplicationUserDeleteWorkflow.js");

const input = {
  applicationId: randomUUID(),
  organizationId: randomUUID(),
  userId: randomUUID(),
  requestId: randomUUID(),
  requestedBy: "apps",
};
const context: runtime.WorkflowExecutionContext = {
  callerService: "iam",
  scope: { kind: "organization", instanceId: "test", organizationId: input.organizationId },
  commandId: "command",
  requestHash: "digest",
};

const users = new Set<string>();
const receipts = new Map<string, unknown>();
const steps: string[] = [];
const append = jest.fn(async (_record: ApplicationAuthAdminCommand) => {});
const publishRequired = jest.fn(async () => {});
const publish = jest.fn(eventReply);
const lockOrganization = jest.fn(async () => true);
/** Every run starts without the workflow history, so only the receipts connect the attempts. */
const run = (execution = context) =>
  new ApplicationUserDeleteWorkflow(
    { runWorkflow: publish } as never,
    {
      applicationAuthAdminAudit: { append },
      applicationAuthLiveStateInvalidation: { publishRequired },
      repository: {
        commandResults: {
          read: async (_ctx: unknown, key: string) =>
            receipts.has(key) ? { value: receipts.get(key) } : undefined,
          once: async (_ctx: unknown, key: string, write: () => Promise<unknown>) => {
            if (!receipts.has(key)) {
              receipts.set(key, await write());
              steps.push(key);
            }
            return receipts.get(key);
          },
        },
        project: { lockOrganization },
        applicationUser: {
          forApplication: () => ({
            removeWithinTransaction: async (userId: string) => users.delete(userId),
          }),
        },
      },
    } as never,
  ).run(input, execution);

beforeEach(() => {
  users.clear();
  users.add(input.userId);
  receipts.clear();
  steps.length = 0;
  jest.clearAllMocks();
  append.mockImplementation(async ({ outcome }) => {
    steps.push("audit:" + outcome);
  });
  publish.mockImplementation(async (...args) => {
    steps.push("event");
    return eventReply(...args);
  });
});

it("SC-ad11 records, deletes and publishes in the order of the durable steps", async () => {
  expect(await run()).toEqual({ deleted: true });
  expect(steps).toEqual([
    "applicationUserDelete.requestedAt",
    "audit:started",
    "applicationUserDelete",
    "audit:success",
    "effect:invalidate",
    "event",
    "effect:publish",
  ]);
  const { deletedAt } = receipts.get("applicationUserDelete") as { deletedAt: string };
  expect(publish.mock.calls[0]![1]).toMatchObject({
    eventType: "applicationUserDeleted",
    payload: { applicationId: input.applicationId, applicationUserId: input.userId, deletedAt },
  });
});

it("SC-ad12 publishes nothing when the deletion transaction fails", async () => {
  lockOrganization.mockResolvedValueOnce(false);
  await expect(run()).rejects.toMatchObject({ code: "TENANT_SUSPENDED" });
  expect(users.has(input.userId)).toBe(true);
  expect(receipts.has("applicationUserDelete")).toBe(false);
  expect(steps).toEqual(["applicationUserDelete.requestedAt", "audit:started"]);
});

it("SC-ad14 publishes the stored deletion when the first publication failed", async () => {
  publish.mockRejectedValueOnce(new Error("Events unavailable"));
  await expect(run()).rejects.toThrow("Events unavailable");
  expect(users.size).toBe(0);
  expect(await run()).toEqual({ deleted: true });
  const [failed, repeated] = publish.mock.calls;
  expect(repeated).toEqual(failed);
  // A repeat after the publication has nothing left to do.
  expect(await run()).toEqual({ deleted: true });
  expect(publish).toHaveBeenCalledTimes(2);
  expect(publishRequired).toHaveBeenCalledTimes(1);
});

it("SC-ad17 does not delete without evidence and repeats the same audit records", async () => {
  append.mockRejectedValueOnce(new Error("Audit unavailable"));
  await expect(run()).rejects.toThrow("Audit unavailable");
  expect(users.has(input.userId)).toBe(true);
  expect(publish).not.toHaveBeenCalled();
  await run();
  await run();
  const records = append.mock.calls.map(([record]) => record);
  const started = records.filter(({ outcome }) => outcome === "started");
  const finished = records.filter(({ outcome }) => outcome === "success");
  expect(started).toHaveLength(3);
  expect(finished).toHaveLength(2);
  for (const group of [started, finished]) {
    expect(new Set(group.map((record) => JSON.stringify(record))).size).toBe(1);
  }
  expect(finished[0]).toMatchObject({
    commandAttemptId: started[0]!.recordId,
    actorType: "external_service",
    actorId: "apps",
  });
});

it("SC-c4wy reports no deletion and publishes nothing for an unknown user", async () => {
  users.clear();
  expect(await run()).toEqual({ deleted: false });
  expect(publish).not.toHaveBeenCalled();
  expect(publishRequired).not.toHaveBeenCalled();
  expect(append.mock.calls.at(-1)![0].safeDiff).toEqual({});
});

it("SC-ad11 accepts only a command of IAM for the organization of the application", async () => {
  for (const change of [
    { commandId: undefined },
    { callerService: "apps" },
    { scope: { ...context.scope, organizationId: randomUUID() } },
  ]) {
    await expect(run({ ...context, ...change } as typeof context)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  }
  expect(steps).toEqual([]);
});
