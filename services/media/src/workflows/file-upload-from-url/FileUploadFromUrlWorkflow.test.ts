import { beforeEach, describe, expect, it, vi } from "vitest";
import { toOperationError } from "../../../../../packages/workflow-runtime/src/core/errors";

const runtime = vi.hoisted(() => {
  let cursor = 0;
  let insideStep = false;
  const checkpoints = new Map<number, { name: string; value: unknown }>();
  const runStep = async <T>(operation: () => Promise<T>, options: { name: string }): Promise<T> => {
    if (insideStep) {
      return operation();
    }
    const id = cursor++;
    const saved = checkpoints.get(id);
    if (saved) {
      if (saved.name !== options.name) {
        throw new Error("DBOSUnexpectedStepError");
      }
      return saved.value as T;
    }
    insideStep = true;
    try {
      const value = await operation();
      checkpoints.set(id, { name: options.name, value });
      return value;
    } finally {
      insideStep = false;
    }
  };
  return {
    DBOS: {
      workflowID: "admission-a",
      runStep,
      sleep: vi.fn(async () => runStep(async () => undefined, { name: "DBOS.sleep" })),
    },
    replay: () => {
      cursor = 0;
    },
    isInsideStep: () => insideStep,
    reset: () => {
      cursor = 0;
      insideStep = false;
      checkpoints.clear();
    },
  };
});

vi.mock("@dbos-inc/dbos-sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@dbos-inc/dbos-sdk")>()),
  DBOS: runtime.DBOS,
}));
vi.mock("@zaytra/service-runtime", async () => ({
  ...(await import("../../../../../packages/workflow-runtime/src/step/retryOperation")),
  DBOS: runtime.DBOS,
  toOperationError,
  ServiceBroker: class {},
  BrokerWorkflows: class {
    constructor(public broker: unknown) {}
    logger = { log: vi.fn(), error: vi.fn() };
  },
  ChildWorkflowStep: () => () => {},
  InjectBroker: () => () => {},
  Policy: () => () => {},
  Workflow: () => () => {},
  WorkflowStep: () => (_target: unknown, key: string, descriptor: PropertyDescriptor) => {
    const original = descriptor.value;
    descriptor.value = function (...args: unknown[]) {
      return runtime.DBOS.runStep(() => original.apply(this, args), { name: `read:${key}` });
    };
  },
  SideEffectStep: () => (_target: unknown, key: string, descriptor: PropertyDescriptor) => {
    const original = descriptor.value;
    descriptor.value = function (...args: unknown[]) {
      return runtime.DBOS.runStep(() => original.apply(this, args), { name: `effect:${key}` });
    };
  },
  eventWorkflowContext: (organizationId: string) => ({
    scope: { kind: "organization", organizationId },
  }),
  ...(await import("../../../../../packages/service-runtime/src/broker/emitEvent")),
  KernelError: class extends Error {
    constructor(
      message: string,
      public code: string,
    ) {
      super(message);
    }
  },
}));
vi.mock("@nestjs/common", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@nestjs/common")>()),
  Inject: () => () => {},
  Injectable: () => () => {},
}));
vi.mock("../../kernel/BaseScript", () => ({ BaseScript: class {} }));
vi.mock("../../kernel/Kernel", () => ({ Kernel: class {} }));
vi.mock("../MediaTransactionalStep", () => ({
  TransactionalStep: () => (_target: unknown, key: string, descriptor: PropertyDescriptor) => {
    const original = descriptor.value;
    descriptor.value = function (...args: unknown[]) {
      return runtime.DBOS.runStep(() => original.apply(this, args), { name: `transaction:${key}` });
    };
  },
}));

import {
  retryCheckpointedOperation,
  retryDurableOperation,
} from "../../../../../packages/workflow-runtime/src/step/retryOperation";
import { FileUploadFromUrlWorkflow } from "./FileUploadFromUrlWorkflow";

const media = vi.hoisted(() => ({ fetch: vi.fn(), analyze: vi.fn(), put: vi.fn() }));
vi.mock("../../infrastructure/media/remoteImageFetch", () => ({
  fetchRemoteImage: media.fetch,
  REMOTE_IMAGE_MAX_BYTES: 25 * 1024 * 1024,
}));
vi.mock("../../infrastructure/media/index", () => ({
  analyzeMedia: media.analyze,
  ALLOWED_IMAGE_UPLOAD_MIME_TYPES: new Set(["image/png"]),
}));
vi.mock("../../repositories/ManagedUpload", () => ({
  ManagedUpload: class {
    async abandonWorkflow() {}
    withStream(_owner: unknown, _cap: number, work: (stream: unknown) => Promise<unknown>) {
      return work({});
    }
    async store() {
      return {
        ...(await media.put()),
        attemptId: "attempt",
        objectKey: "unique",
        contentHash: "hash",
        sizeBytes: 5,
      };
    }
  },
}));
import { FileUploadFromUrlItemWorkflow } from "../file-upload-from-url-item/FileUploadFromUrlItemWorkflow";
import { registerAuditContract } from "@zaytra/event-contracts";
import { runtimeDeclaration } from "../../runtime-declaration";

for (const { eventType, ...policy } of runtimeDeclaration.contributions?.auditContracts ?? []) {
  registerAuditContract(eventType, { service: runtimeDeclaration.service, ...policy });
}

beforeEach(() => {
  runtime.reset();
  vi.clearAllMocks();
});

describe("URL upload recovery", () => {
  it("replays a failed admission followed by a local getResult without shifting checkpoints", async () => {
    const operation = vi
      .fn()
      .mockRejectedValueOnce({ code: "ECONNRESET", message: "Connection lost" })
      .mockImplementation(async () =>
        runtime.DBOS.runStep(async () => ({ fileId: "file" }), { name: "DBOS.getResult" }),
      );
    expect(await retryCheckpointedOperation(operation)).toEqual({ fileId: "file" });
    expect(operation).toHaveBeenCalledTimes(2);
    runtime.replay();
    expect(await retryCheckpointedOperation(operation)).toEqual({ fileId: "file" });
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it("replays successful child results without calling the broker again", async () => {
    const operation = vi.fn(async () =>
      runtime.DBOS.runStep(async () => ({ fileId: "file" }), { name: "DBOS.getResult" }),
    );
    await retryCheckpointedOperation(operation);
    operation.mockRejectedValue({ code: "ECONNRESET", message: "Connection lost" });
    runtime.replay();
    expect(await retryCheckpointedOperation(operation)).toEqual({ fileId: "file" });
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("keeps a permanent source failure permanent during replay", async () => {
    const operation = vi
      .fn()
      .mockRejectedValue({ message: "REMOTE_IMAGE_HTTP_STATUS", retryable: false });
    await expect(retryCheckpointedOperation(operation)).rejects.toMatchObject({
      message: "REMOTE_IMAGE_HTTP_STATUS",
    });
    runtime.replay();
    await expect(retryCheckpointedOperation(operation)).rejects.toMatchObject({
      message: "REMOTE_IMAGE_HTTP_STATUS",
    });
    expect(operation).toHaveBeenCalledTimes(1);
    expect(runtime.DBOS.sleep).not.toHaveBeenCalled();
  });

  it("calls transactional operations from the workflow body", async () => {
    const operation = vi.fn(async () => {
      expect(runtime.isInsideStep()).toBe(false);
      return runtime.DBOS.runStep(async () => true, { name: "transaction" });
    });
    expect(await retryDurableOperation(operation)).toBe(true);
    runtime.replay();
    expect(await retryDurableOperation(operation)).toBe(true);
  });

  it("another actor waits for admission and never enqueues duplicate children", async () => {
    let admitted = false;
    const repository = {
      create: vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false),
      read: vi.fn(async () => ({ admitted })),
      markAdmitted: vi.fn(async () => {
        admitted = true;
      }),
    };
    const broker = { startWorkflow: vi.fn(async () => ({ status: "started" })) };
    const workflow = new FileUploadFromUrlWorkflow(
      broker as never,
      {
        runScript: async (
          script: { name: string },
          params: { jobId: string; urls: string[] },
          context: unknown,
        ) => {
          if (script.name === "UrlUploadJobCreateScript") {
            return repository.create(context, params.jobId, params.urls);
          }
          if (script.name === "UrlUploadAdmissionCommitScript") {
            return repository.markAdmitted();
          }
          return repository.read();
        },
      } as never,
    );
    const input = {
      requestKey: "key",
      urls: ["https://example.com/image"],
      context: {
        organizationId: "org",
        projectId: "project",
        userId: "actor-a",
      },
    };
    const first = await workflow.run(input);
    expect(repository.markAdmitted).toHaveBeenCalledTimes(1);
    runtime.reset();
    admitted = false;
    runtime.DBOS.sleep.mockImplementationOnce(async () => {
      admitted = true;
    });
    const repeated = await workflow.run({
      ...input,
      context: { ...input.context, userId: "actor-b" },
    });
    expect(repeated).toEqual(first);
    expect(broker.startWorkflow).toHaveBeenCalledTimes(1);
    expect(repository.markAdmitted).toHaveBeenCalledTimes(1);
    expect(repository.read).toHaveBeenCalledTimes(2);
  });
});

function itemInput(sourceUrl = "https://example.com/image") {
  return {
    itemKey: "job:0",
    jobId: "job",
    position: 0,
    sourceUrl,
    context: {
      organizationId: "org",
      projectId: "project",
      userId: "actor",
    },
  };
}

function itemStates(runScript: ReturnType<typeof vi.fn>) {
  return runScript.mock.calls
    .filter((call) => call[0].name === "UrlUploadItemStateScript")
    .map((call) => call[1] as { status: string; fileId: string | null; errorCode: string | null });
}

function itemKernel(runScript: ReturnType<typeof vi.fn>) {
  return {
    repository: {
      commandResults: {
        application: async (subject: unknown, positions: number[], groupId = "aggregate") => ({
          subject,
          positions,
          groupId,
          applicationSequence: "1",
          appliedAt: "2026-01-01T00:00:00.000Z",
        }),
      },
    },
    runScript,
    runWithWorkflowContext: (_context: unknown, work: () => unknown) => work(),
  };
}

describe("URL upload infrastructure failures", () => {
  it("records only classified source failures on the item", async () => {
    const write = vi.fn();
    media.fetch.mockRejectedValueOnce({
      code: "REMOTE_IMAGE_HTTP_STATUS",
      message: "Source failed",
      retryable: false,
    });
    const workflow = new FileUploadFromUrlItemWorkflow(
      { runWorkflow: vi.fn() } as never,
      itemKernel(write) as never,
    );
    await workflow.run(itemInput());
    expect(itemStates(write).map((state) => state.status)).toEqual(["PROCESSING", "FAILED"]);
    expect(itemStates(write)[1]?.errorCode).toBe("REMOTE_IMAGE_HTTP_STATUS");
  });
  it("does not turn an unclassified internal failure into FAILED", async () => {
    const write = vi.fn();
    media.fetch.mockRejectedValueOnce({
      code: "STORAGE_CONFIGURATION_INVALID",
      message: "Internal failure",
      retryable: false,
    });
    const workflow = new FileUploadFromUrlItemWorkflow(
      { runWorkflow: vi.fn() } as never,
      itemKernel(write) as never,
    );
    await expect(workflow.run(itemInput())).rejects.toMatchObject({
      code: "STORAGE_CONFIGURATION_INVALID",
    });
    expect(itemStates(write).map((state) => state.status)).toEqual(["PROCESSING"]);
  });
});

describe("URL image ingest creation and audit", () => {
  const input = itemInput("https://example.com/image?secret=signature");
  function setup(existing: boolean) {
    media.fetch.mockResolvedValue({ content: Buffer.from("image"), declaredMimeType: "image/png" });
    media.analyze.mockResolvedValue({ mimeType: "image/png", ext: "png" });
    media.put.mockResolvedValue({ etag: "etag" });
    const commit = {
      fileId: "file",
      contentHash: "hash",
      reused: false,
      auditChanges: [
        { path: "mimeType", kind: "SET", after: { state: "VISIBLE", value: "image/png" } },
      ],
    };
    const runScript = vi.fn(async (script: { name: string }) => {
      if (script.name === "UrlUploadImageFindScript") {
        return existing ? { fileId: "file", contentHash: "hash", reused: true } : null;
      }
      if (script.name === "UrlUploadImageCommitScript") {
        return commit;
      }
      return undefined;
    });
    const broker = { runWorkflow: vi.fn().mockResolvedValue(undefined) };
    const workflow = new FileUploadFromUrlItemWorkflow(
      broker as never,
      itemKernel(runScript) as never,
    );
    return { workflow, broker, runScript };
  }
  const commits = (runScript: ReturnType<typeof vi.fn>) =>
    runScript.mock.calls.filter((call) => call[0].name === "UrlUploadImageCommitScript");
  it("publishes fileCreated with committed audit facts and trusted actor", async () => {
    const { workflow, broker, runScript } = setup(false);
    await workflow.run(input);
    expect(broker.runWorkflow).toHaveBeenCalledTimes(1);
    const [name, event, identity] = broker.runWorkflow.mock.calls[0]!;
    expect(name).toBe("events.emit");
    expect(event).toMatchObject({
      eventType: "fileCreated",
      actor: { type: "user", id: "actor" },
      subject: { type: "File", id: "file" },
      emitKey: "file:file",
      audit: {
        kind: "aggregate-mutation",
        action: "CREATE",
        command: "fileUploadFromUrl",
        operations: [
          { changes: [{ path: "mimeType", after: { state: "VISIBLE", value: "image/png" } }] },
        ],
      },
    });
    expect(identity).toMatchObject({
      source: "workflow",
      stepId: "emitFileCreated",
      callId: "file",
    });
    expect(JSON.stringify(event)).not.toContain("signature");
    expect(JSON.stringify(event)).not.toContain("objectKey");
    expect(itemStates(runScript).at(-1)).toMatchObject({ status: "SUCCEEDED", fileId: "file" });
  });
  it("does not publish an event or download when reusing a File", async () => {
    const { workflow, broker, runScript } = setup(true);
    await workflow.run(input);
    expect(itemStates(runScript).at(-1)).toMatchObject({ status: "SUCCEEDED", fileId: "file" });
    expect(broker.runWorkflow).not.toHaveBeenCalled();
    expect(media.fetch).not.toHaveBeenCalled();
    expect(media.put).not.toHaveBeenCalled();
  });
  it("classifies malformed image content as a source failure before writing storage", async () => {
    const { workflow, broker, runScript } = setup(false);
    media.analyze.mockRejectedValueOnce(new Error("Unexpected end of image"));
    await workflow.run(input);
    expect(itemStates(runScript).at(-1)).toMatchObject({
      status: "FAILED",
      errorCode: "REMOTE_IMAGE_TYPE_UNSUPPORTED",
    });
    expect(media.put).not.toHaveBeenCalled();
    expect(broker.runWorkflow).not.toHaveBeenCalled();
  });
  it("does not publish when a concurrent commit has already created the File", async () => {
    const { workflow, broker, runScript } = setup(false);
    runScript.mockImplementation(async (script: { name: string }) => {
      if (script.name === "UrlUploadImageFindScript") {
        return null;
      }
      if (script.name === "UrlUploadImageCommitScript") {
        return { fileId: "file", contentHash: "hash", reused: true, auditChanges: [] };
      }
      return undefined;
    });
    await workflow.run(input);
    expect(broker.runWorkflow).not.toHaveBeenCalled();
  });
  it("SC-uij5: retries S3 backpressure and publishes only after commit", async () => {
    const { workflow, broker, runScript } = setup(false);
    media.put.mockRejectedValueOnce({ code: "SlowDown", message: "Storage is busy" });
    await workflow.run(input);
    expect(media.put).toHaveBeenCalledTimes(2);
    expect(commits(runScript)).toHaveLength(1);
    expect(broker.runWorkflow).toHaveBeenCalledTimes(1);
  });
  it("SC-uij5: replays committed File after a publication outage without recreating it", async () => {
    const { workflow, broker, runScript } = setup(false);
    broker.runWorkflow.mockRejectedValueOnce({
      code: "ECONNRESET",
      message: "Event transport lost",
    });
    await workflow.run(input);
    const first = broker.runWorkflow.mock.calls[0];
    expect(broker.runWorkflow.mock.calls[1]).toEqual(first);
    runtime.replay();
    runScript.mockRejectedValue(new Error("Database is unavailable during replay"));
    await workflow.run(input);
    expect(broker.runWorkflow).toHaveBeenCalledTimes(2);
    expect(commits(runScript)).toHaveLength(1);
    expect(media.put).toHaveBeenCalledTimes(1);
  });
});
