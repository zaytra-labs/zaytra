import { beforeEach, describe, expect, it, vi } from "vitest";
import { FileDeleteWorkflow } from "./FileDeleteWorkflow.js";
import { FileHardDeleteWorkflow } from "../file-hard-delete/FileHardDeleteWorkflow.js";
import { FileDeleteCleanupWorkflow } from "../file-delete-cleanup/FileDeleteCleanupWorkflow.js";

const runtime = vi.hoisted(() => ({
  dbos: { workflowID: "workflow", sleep: vi.fn(async () => {}) },
  emit: vi.fn(),
  audit: vi.fn(),
  child: vi.fn(),
}));
vi.mock("@dbos-inc/dbos-sdk", () => ({ DBOS: runtime.dbos }));
vi.mock("@nestjs/common", () => ({ Inject: () => () => {}, Injectable: () => () => {} }));
vi.mock("../../kernel/Kernel.js", () => ({ Kernel: class {} }));
vi.mock("./scripts/index.js", () => ({ FileDeleteScript: class {} }));
vi.mock("@zaytra/event-contracts", () => ({
  aggregateMutationAudit: (_event: string, audit: unknown) => audit,
}));
vi.mock("@zaytra/service-runtime/platform", () => ({ emitPlatformEvent: runtime.audit }));
vi.mock("../CommandEffects.js", () => ({
  CommandEffects: class {
    run(_key: string, invoke: () => Promise<unknown>) {
      return invoke();
    }
  },
}));
vi.mock("../MediaTransactionalStep.js", () => ({ TransactionalStep: () => () => {} }));
vi.mock("@zaytra/service-runtime", () => ({
  BrokerWorkflows: class {
    constructor(public broker: unknown) {}
    logger = { error: vi.fn(), log: vi.fn() };
  },
  ServiceBroker: class {},
  DBOS: runtime.dbos,
  Workflow: () => () => {},
  Policy: () => () => {},
  ChildWorkflowStep: () => () => {},
  SideEffectStep: () => () => {},
  WorkflowStep: () => () => {},
  InjectBroker: () => () => {},
  eventWorkflowContext: () => ({}),
  emitEvent: runtime.emit,
  isTransientOperationFailure: (e: { retryable: boolean }) => e.retryable,
}));

const context = { projectId: "project", organizationId: "org", requestId: "req", locale: "en" };
const input = { context, fileId: "file", permanent: true };
const receipt = {
  fileId: "file",
  organizationId: "org",
  ownerType: "project",
  ownerId: "project",
  generation: "g",
  appliedAt: "2026-01-01T00:00:00.123456Z",
  applicationSequence: "32",
  accepted: false,
};
const broker = { runWorkflow: runtime.child };
function harness(changed = true) {
  const acknowledge = vi.fn();
  const storage = { deleteObject: vi.fn() };
  const findReceipt = vi.fn().mockResolvedValue(receipt);
  const kernel = {
    repository: {
      commandResults: {
        application: async () => ({ groupId: "aggregate" }),
        once: (_ctx: unknown, _key: string, run: () => Promise<unknown>) => run(),
      },
      file: { lockById: vi.fn(), findAnyById: vi.fn().mockResolvedValue(null) },
      fileDeletionState: { receipt: findReceipt, acknowledge },
    },
    storage,
    runWithWorkflowContext: (_ctx: unknown, run: () => Promise<unknown>) => run(),
    runScript: vi
      .fn()
      .mockResolvedValue({ changed, deletedFileId: "file", generation: "g", userErrors: [] }),
  };
  return {
    workflow: new FileDeleteWorkflow(broker as never, kernel as never),
    hard: new FileHardDeleteWorkflow(broker as never, kernel as never),
    cleanup: new FileDeleteCleanupWorkflow(broker as never, kernel as never),
    storage,
    acknowledge,
    findReceipt,
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  runtime.dbos.workflowID = "workflow";
  runtime.audit.mockResolvedValue({ eventId: "audit", status: "pending" });
  runtime.emit.mockResolvedValue({ eventId: "accepted", status: "pending" });
});
describe("permanent deletion", () => {
  it("reports a skip while preserving the first soft publication", async () => {
    runtime.child.mockResolvedValue({ deleted: false, skipped: "busy" });
    const result = await harness().workflow.run(input, { commandId: "delete" } as never);
    expect(runtime.emit.mock.calls[0]![1].audit.applications).toEqual([{ groupId: "aggregate" }]);
    expect(runtime.emit.mock.calls[0]![2].workflowId).toBe("delete");
    expect(result.deletedFileId).toBeNull();
    expect(result.userErrors[0]?.code).toBe("FILE_BEING_DELETED");
    expect(runtime.emit.mock.invocationCallOrder[0]).toBeLessThan(
      runtime.child.mock.invocationCallOrder[0]!,
    );
  });
  it("does not repeat the soft event for trash or convert an outage to success", async () => {
    runtime.child.mockRejectedValue(new Error("unavailable"));
    await expect(harness(false).workflow.run(input)).rejects.toThrow("unavailable");
    expect(runtime.emit).not.toHaveBeenCalled();
  });
  it("SC-md88 SC-hd8q resumes a pending receipt without touching storage", async () => {
    const { hard, acknowledge, storage, findReceipt } = harness();
    runtime.child
      .mockResolvedValueOnce({ success: false, needsAttention: true })
      .mockResolvedValueOnce({ success: true });
    const target = { ...input, generation: "g" };
    await expect(hard.run(target)).rejects.toThrow("MEDIA_CLEANUP_PENDING");
    expect(acknowledge).not.toHaveBeenCalled();
    await expect(hard.run(target)).resolves.toEqual({ deleted: true });
    expect(acknowledge).toHaveBeenCalledOnce();
    findReceipt.mockResolvedValue({ ...receipt, accepted: true });
    await expect(hard.run(target)).resolves.toEqual({ deleted: true });
    expect(runtime.child).toHaveBeenCalledTimes(2);
    expect(runtime.child.mock.calls[1]).toEqual(runtime.child.mock.calls[0]);
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });
  it("SC-cl4g refuses a conflicting owner", async () => {
    await expect(harness().cleanup.run({ ...receipt, ownerId: "different" })).resolves.toEqual({
      success: false,
      needsAttention: true,
    });
    expect(runtime.audit).not.toHaveBeenCalled();
    expect(runtime.emit).not.toHaveBeenCalled();
  });
  it("SC-cl2y refuses a receipt that is missing or names another owner type", async () => {
    const { cleanup, findReceipt } = harness();
    for (const stored of [null, { ...receipt, ownerType: "organization" }]) {
      findReceipt.mockResolvedValue(stored);
      await expect(cleanup.run(receipt)).resolves.toEqual({ success: false, needsAttention: true });
    }
    expect(runtime.audit).not.toHaveBeenCalled();
    expect(runtime.emit).not.toHaveBeenCalled();
    const { error } = (cleanup as unknown as { logger: { error: ReturnType<typeof vi.fn> } })
      .logger;
    expect(error).toHaveBeenCalledTimes(2);
    expect(error.mock.calls[0]![0]).toMatchObject({ fileId: "file", workflowId: "workflow" });
  });
  it("SC-cl2w an organization file is published in its own organization without a project fact", async () => {
    const { cleanup, findReceipt } = harness();
    const owned = {
      ...receipt,
      organizationId: "org",
      ownerType: "organization",
      ownerId: "org",
      applicationSequence: null,
    };
    findReceipt.mockResolvedValue(owned);
    await expect(cleanup.run(owned as never)).resolves.toEqual({ success: true });
    expect(runtime.audit).not.toHaveBeenCalled();
    expect(runtime.emit.mock.calls.map((call) => call[1])).toEqual([
      {
        eventType: "fileHardDeleted",
        payload: { fileId: "file" },
        context: { organizationId: "org" },
        subject: { type: "file", id: "file" },
        actor: { type: "service" },
        emitKey: "file:hardDeleted:file",
      },
    ]);
  });
  it("SC-cl4f requires the private purge fact before public cleanup and replays its original application", async () => {
    runtime.audit.mockResolvedValueOnce(null);
    const { cleanup } = harness();
    await expect(cleanup.run(receipt)).resolves.toEqual({ success: false, needsAttention: true });
    expect(runtime.emit).not.toHaveBeenCalled();
    runtime.dbos.workflowID = "reconciliation";
    await expect(cleanup.run(receipt)).resolves.toEqual({ success: true });
    expect(runtime.audit.mock.calls[0]!.slice(1)).toEqual(runtime.audit.mock.calls[1]!.slice(1));
    expect(runtime.audit.mock.calls[0]![1]).toMatchObject({
      eventType: "projectFilePurged",
      audit: {
        projectId: "project",
        applications: [
          {
            subject: { type: "File", id: "file" },
            appliedAt: receipt.appliedAt,
            applicationSequence: receipt.applicationSequence,
          },
        ],
      },
    });
    expect(runtime.emit).toHaveBeenCalledOnce();
    // The public acknowledgement is lost as well: both publications keep their identity.
    runtime.emit.mockReset().mockResolvedValueOnce(null);
    runtime.emit.mockResolvedValue({ eventId: "accepted", status: "pending" });
    await expect(cleanup.run(receipt)).resolves.toEqual({ success: false, needsAttention: true });
    await expect(cleanup.run(receipt)).resolves.toEqual({ success: true });
    for (const publication of [runtime.audit, runtime.emit]) {
      const [first, ...repeated] = publication.mock.calls.map((call) => call.slice(1));
      for (const call of repeated) {
        expect(call).toEqual(first);
      }
    }
    expect(runtime.emit.mock.calls[0]![1].payload).toEqual({ fileId: "file" });
  });
  it("SC-cl3q SC-cl5w SC-de47 bounds retries and preserves one event key", async () => {
    runtime.emit.mockRejectedValue({ retryable: true });
    const { cleanup, storage } = harness();
    await expect(cleanup.run(receipt)).resolves.toEqual({
      success: false,
      needsAttention: true,
    });
    expect(runtime.emit).toHaveBeenCalledTimes(4);
    expect(storage.deleteObject).not.toHaveBeenCalled();
    const { error } = (cleanup as unknown as { logger: { error: ReturnType<typeof vi.fn> } })
      .logger;
    expect(error).toHaveBeenCalledWith(
      {
        fileId: "file",
        workflowId: "workflow",
        error: expect.stringMatching(/^(Publication temporarily unavailable|Cleanup rejected)$/),
      },
      "File cleanup failed, needs manual attention",
    );
    runtime.dbos.workflowID = "reconciliation";
    runtime.emit.mockResolvedValue({ eventId: "accepted", status: "pending" });
    await expect(harness().cleanup.run(receipt)).resolves.toEqual({ success: true });
    for (const call of runtime.emit.mock.calls) {
      expect(call.slice(1)).toEqual(runtime.emit.mock.calls[0]!.slice(1));
    }
    expect(new Set(runtime.emit.mock.calls.map((call) => call[1].emitKey))).toEqual(
      new Set(["file:hardDeleted:file"]),
    );
  });
});
