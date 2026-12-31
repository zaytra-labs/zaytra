import { describe, expect, it, vi } from "vitest";
import { storageAttempt } from "../../lifecycle/storageAttempt.js";
import { FileHardDeleteWorkflow } from "./FileHardDeleteWorkflow";
import { FileGarbageCollectorGlobalWorkflow } from "../file-garbage-collector/FileGarbageCollectorWorkflow";

vi.mock("@zaytra/service-runtime", () => ({
  DBOS: {
    now: async () => 0,
    sleep: async () => {},
    workflowID: "current",
    getWorkflowStatus: async (id: string) => {
      if (id === "unknown") {
        throw new Error("unavailable");
      }
      return { status: id === "finished" ? "ERROR" : "PENDING" };
    },
  },
  ServiceBroker: class {},
  BrokerWorkflows: class {
    logger = { warn: vi.fn(), error: vi.fn(), log: vi.fn() };
    constructor(readonly broker: unknown) {}
  },
  Workflow: () => () => {},
  WorkflowStep: () => () => {},
  SideEffectStep: () => () => {},
  ChildWorkflowStep: () => () => {},
  InjectBroker: () => () => {},
  eventWorkflowContext: (organizationId: string) => ({
    scope: { kind: "organization", organizationId },
  }),
}));
vi.mock("../MediaTransactionalStep", () => ({ TransactionalStep: () => () => {} }));
vi.mock("../../kernel/Kernel", () => ({ Kernel: class {} }));
vi.mock("../../lifecycle/ProfileCollection", () => ({
  ProfileCollection: class {
    async batch() {
      return [];
    }
  },
}));
vi.mock("../../repositories/ManagedUpload", () => ({
  ManagedUpload: class {
    async expired() {
      return [];
    }
  },
}));
const collection = vi.hoisted(() => ({ batch: vi.fn(), deferUnresolved: vi.fn() }));
vi.mock("../../repositories/CollectionRepository", () => ({
  CollectionRepository: class {
    scanPosition = async () => ({ revision: "0", stamp: null, fileId: null });
    advanceScan = async () => "1";
    batch = collection.batch;
    deferUnresolved = collection.deferUnresolved;
  },
}));

it("SC-md14 rejects an authorization delayed beyond the whole request budget", async () => {
  const deleteObjectOnce = vi.fn();
  const result = await storageAttempt(
    { deleteObjectOnce } as never,
    { bucket: "bucket", key: "key" },
    { requestId: "request", remainingMs: 200_000 },
    performance.now() - 61_000,
  );
  expect(result.kind).toBe("lost");
  expect(deleteObjectOnce).not.toHaveBeenCalled();
});

it.each([false, true])(
  "rechecks a resumed claim before storage and removal, storageAllowed=%s",
  async (storageAllowed) => {
    const token = {
      fileId: "file",
      generation: "g",
      workflowId: "current",
      startedAt: "stamp",
      attemptId: "attempt",
    };
    const authorizeStorage = vi
      .fn()
      .mockResolvedValue(storageAllowed ? { requestId: "request", remainingMs: 200000 } : null);
    const finalize = vi.fn().mockResolvedValue(null);
    const deleteObject = vi.fn(),
      runWorkflow = vi.fn();
    const repository = {
      txManager: { run: (work: () => Promise<unknown>) => work() },
      file: {
        lockById: vi.fn(),
        findAnyById: async () => ({ provider: "S3", assetGroupId: "group", deletedAt: "stamp" }),
      },
      assetGroup: {
        findById: async () => ({ ownerType: "project", ownerId: "project", organizationId: "org" }),
      },
      fileDeletionState: {
        findByFileId: async () => ({ deletionState: "SOFT_DELETED" }),
        claim: async () => token,
        authorizeStorage,
        finalize,
      },
      fileBackRef: { activeUsage: async () => [] },
      s3Object: { findByFileId: async () => ({ bucketId: "bucket", objectKey: "key" }) },
      bucket: { findAnyById: async () => ({ bucketName: "bucket" }) },
    };
    const workflow = new FileHardDeleteWorkflow(
      { runWorkflow } as never,
      { repository, storage: { deleteObjectOnce: deleteObject } } as never,
    );
    expect(
      await workflow.run({ fileId: "file", generation: "g", context: { organizationId: "org" } }),
    ).toEqual({
      deleted: false,
      skipped: "lock_lost",
    });
    expect(authorizeStorage).toHaveBeenCalledWith(token);
    expect(deleteObject).toHaveBeenCalledTimes(storageAllowed ? 1 : 0);
    if (storageAllowed) {
      expect(finalize).toHaveBeenCalledWith(token, "org");
    } else {
      expect(finalize).not.toHaveBeenCalled();
    }
    expect(runWorkflow).not.toHaveBeenCalled();
  },
);

it("SC-gc3s GC preserves live and unknown leases and verifies the original organization once per project", async () => {
  const leases = ["active", "unknown", "finished"].map((workflowId) => ({
    workflowId,
    fileId: workflowId,
    startedAt: "stamp",
    generation: "g",
    attemptId: "attempt",
  }));
  const files = ["a", "b", "mismatch"].map((fileId) => ({
    fileId,
    generation: "g",
    projectId: "project",
    organizationId: fileId === "mismatch" ? "other" : "org",
  }));
  collection.batch.mockImplementation(async (phase: string) => {
    if (phase === "stale") {
      return leases.map((previous) => ({ fileId: previous.fileId, previous }));
    }
    if (phase === "trash") {
      return files;
    }
    return [];
  });
  const failClaim = vi.fn().mockResolvedValue(true);
  const broker = {
    call: vi.fn().mockResolvedValue({ organizationId: "org" }),
    runWorkflow: vi.fn().mockResolvedValue({ deleted: true }),
    completeScheduledTask: vi.fn(),
  };
  const workflow = new FileGarbageCollectorGlobalWorkflow(
    broker as never,
    { repository: { fileDeletionState: { resetStale: failClaim } } } as never,
  );
  expect(await workflow.run({ run: {} as never })).toMatchObject({
    stuckReset: 1,
    batchesProcessed: 1,
    deleted: 2,
    skipped: 1,
  });
  expect(failClaim).toHaveBeenCalledTimes(1);
  expect(failClaim).toHaveBeenCalledWith(leases[2], "1970-01-01T00:00:00.000000Z");
  expect(broker.call).toHaveBeenCalledTimes(1);
  expect(broker.call).toHaveBeenCalledWith("iam.mediaProjectOrganization", {
    projectId: "project",
  });
  expect(collection.deferUnresolved).toHaveBeenCalledWith([files[2]]);
  expect(broker.runWorkflow.mock.calls.map((call) => call[1].fileId)).toEqual(["a", "b"]);
  for (const fileId of ["a", "b"]) {
    expect(broker.runWorkflow).toHaveBeenCalledWith(
      "media.fileHardDelete",
      {
        fileId,
        generation: "g",
        gcAt: "1970-01-01T00:00:00.000000Z",
        context: { organizationId: "org" },
      },
      expect.objectContaining({ organizationId: "org", callId: fileId + ":g" }),
      expect.anything(),
    );
  }
});

describe("permanent deletion of a stored file", () => {
  const token = {
    fileId: "file",
    generation: "g",
    workflowId: "current",
    startedAt: "stamp",
    attemptId: "attempt",
  };
  const trashed = { provider: "S3", assetGroupId: "group", deletedAt: "stamp" };

  function removal(file: object | null, state: object = { deletionState: "SOFT_DELETED" }) {
    const deleteObject = vi.fn();
    const runWorkflow = vi.fn();
    const claim = vi.fn().mockResolvedValue(token);
    const failClaim = vi.fn().mockResolvedValue(true);
    const finalize = vi.fn();
    const repository = {
      txManager: { run: (work: () => Promise<unknown>) => work() },
      file: { lockById: vi.fn(), findAnyById: async () => file },
      assetGroup: {
        findById: async () => ({ ownerType: "project", ownerId: "project", organizationId: "org" }),
      },
      fileDeletionState: {
        receipt: async () => null,
        findByFileId: async () => state,
        claim,
        authorizeStorage: async () => ({ requestId: "request", remainingMs: 200000 }),
        retryRejected: async () => true,
        failClaim,
        finalize,
      },
      fileBackRef: { activeUsage: async () => [] },
      s3Object: { findByFileId: async () => ({ bucketId: "bucket", objectKey: "key" }) },
      bucket: { findAnyById: async () => ({ bucketName: "bucket" }) },
    };
    const workflow = new FileHardDeleteWorkflow(
      { runWorkflow } as never,
      { repository, storage: { deleteObjectOnce: deleteObject } } as never,
    );
    const run = () =>
      workflow.run({ fileId: "file", generation: "g", context: { organizationId: "org" } });
    return { run, deleteObject, runWorkflow, claim, failClaim, finalize };
  }

  it.each([
    ["file_not_found", null, undefined],
    ["wrong_state:ACTIVE", { ...trashed, deletedAt: null }, { deletionState: "ACTIVE" }],
    ["fatal_error", trashed, { deletionState: "SOFT_DELETED", deletionErrorCode: "FATAL" }],
  ])("SC-hd2w SC-hd2x SC-hd2y skips with %s before any change", async (skipped, file, state) => {
    const { run, deleteObject, runWorkflow, claim, failClaim } = removal(file, state);
    expect(await run()).toEqual({ deleted: false, skipped });
    for (const effect of [claim, failClaim, deleteObject, runWorkflow]) {
      expect(effect).not.toHaveBeenCalled();
    }
  });

  it.each([
    ["SlowDown", "RETRYABLE"],
    ["AccessDenied", "FATAL"],
  ])("SC-hd7q SC-hd7r keeps the file in the trash after %s as %s", async (code, stored) => {
    const { run, deleteObject, runWorkflow, failClaim, finalize } = removal(trashed);
    deleteObject.mockRejectedValue(Object.assign(new Error("refused"), { code }));
    await expect(run()).rejects.toThrow("MEDIA_STORAGE_DELETE_REJECTED");
    expect(failClaim.mock.calls).toEqual([[token, expect.any(String), stored, "request"]]);
    expect(finalize).not.toHaveBeenCalled();
    expect(runWorkflow).not.toHaveBeenCalled();
  });
});

describe("collection counters", () => {
  function collector(outcome: object) {
    const broker = {
      call: vi.fn().mockResolvedValue({ organizationId: "org" }),
      runWorkflow: vi.fn().mockResolvedValue(outcome),
      completeScheduledTask: vi.fn(),
    };
    const workflow = new FileGarbageCollectorGlobalWorkflow(broker as never, {} as never);
    const { warn } = (workflow as unknown as { logger: { warn: ReturnType<typeof vi.fn> } }).logger;
    return { broker, warn, run: () => workflow.run({ run: {} as never }) };
  }
  const nothing = {
    stuckReset: 0,
    batchesProcessed: 0,
    attempted: 0,
    deleted: 0,
    skipped: 0,
    failed: 0,
  };

  it("SC-gc6s a run without work returns zeros and starts nothing", async () => {
    collection.batch.mockReset().mockResolvedValue([]);
    const { broker, run } = collector({ deleted: true });
    expect(await run()).toEqual(nothing);
    expect(broker.runWorkflow).not.toHaveBeenCalled();
  });

  it("SC-gc6t a file that changed before the deletion counts as attempted and skipped", async () => {
    const target = { fileId: "a", generation: "g", projectId: "project", organizationId: "org" };
    collection.batch
      .mockReset()
      .mockImplementation(async (phase: string) => (phase === "trash" ? [target] : []));
    const { broker, run } = collector({ deleted: false, skipped: "wrong_state:ACTIVE" });
    expect(await run()).toEqual({ ...nothing, batchesProcessed: 1, attempted: 1, skipped: 1 });
    expect(broker.runWorkflow).toHaveBeenCalledTimes(1);
  });

  /** Every batch of the trash is full, so only the limit can end the phase. */
  function trashOf(batches: number) {
    let batch = 0;
    collection.batch.mockReset().mockImplementation(async (phase: string) => {
      if (phase !== "trash" || batch === batches) {
        return [];
      }
      batch++;
      return Array.from({ length: 100 }, (_, index) => ({
        fileId: `${batch}-${index}`,
        generation: "g",
        projectId: "project",
        organizationId: "org",
      }));
    });
  }

  it("SC-gc5u SC-gc5x a full batch runs ten removals at a time and gives every file an attempt", async () => {
    trashOf(1);
    const { broker, run } = collector({ deleted: true });
    let running = 0;
    let peak = 0;
    broker.runWorkflow.mockImplementation(async (_name: string, { fileId }: { fileId: string }) => {
      peak = Math.max(peak, ++running);
      await new Promise((resolve) => setImmediate(resolve));
      running--;
      if (fileId === "1-3") {
        throw new Error("storage unavailable");
      }
      return { deleted: true };
    });
    expect(await run()).toEqual({
      ...nothing,
      batchesProcessed: 1,
      attempted: 100,
      deleted: 99,
      failed: 1,
    });
    expect(peak).toBe(10);
    const attempted = broker.runWorkflow.mock.calls.map((call) => call[1].fileId);
    expect(attempted).toEqual(Array.from({ length: 100 }, (_, index) => `1-${index}`));
  });

  it("SC-gc5w shares the candidate limit across receipts, trash and expired files", async () => {
    let count = 0;
    collection.batch.mockReset().mockImplementation(async (phase: string) => {
      if (phase === "stale") {
        return [];
      }
      if (phase === "pending") {
        return [{ fileId: "receipt", generation: "g", organizationId: "org" }];
      }
      if (phase === "expired") {
        throw new Error("Candidate budget already exhausted");
      }
      return Array.from({ length: 100 }, () => ({
        fileId: String(++count),
        generation: "g",
        organizationId: "org",
      }));
    });
    const { run } = collector({ deleted: true });
    expect(await run()).toEqual({
      ...nothing,
      batchesProcessed: 50,
      attempted: 4901,
      deleted: 4901,
    });
  });

  it("SC-gc5w a run stops after 50 full batches and reports the limit", async () => {
    trashOf(51);
    const { broker, run, warn } = collector({ deleted: true });
    expect(await run()).toEqual({
      ...nothing,
      batchesProcessed: 50,
      attempted: 5000,
      deleted: 5000,
    });
    const attempted = broker.runWorkflow.mock.calls.map((call) => call[1].fileId);
    expect(attempted.at(-1)).toBe("50-99");
    expect(warn.mock.calls).toEqual([
      [{ phase: "trash" }, "Media collection reached its batch limit"],
    ]);
    expect(broker.completeScheduledTask).toHaveBeenCalledTimes(1);
  });
});
