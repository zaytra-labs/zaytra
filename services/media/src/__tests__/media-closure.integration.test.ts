import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { jest, afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import * as sdk from "@dbos-inc/dbos-sdk";
import { Logger } from "@nestjs/common";
import * as runtime from "@zaytra/service-runtime";
import { drizzle } from "drizzle-orm/node-postgres";
import { moveToTrash } from "../lifecycle/FileLifecycle.js";
import {
  contend,
  isolatedPostgres,
  postgresTestUrl,
} from "../../../../scripts/testing/postgres.js";
import { initializeRuntimeStorage } from "../../../../packages/workflow-runtime/src/module/runtimeStorage.js";
import {
  ScheduledTaskRuns,
  type ScheduledTaskOptions,
  type ScheduledTaskRun,
} from "../../../../packages/workflow-runtime/src/schedule/ScheduledTaskRuns.js";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { registerAuditContract } from "@zaytra/event-contracts";
import { runtimeDeclaration } from "../runtime-declaration.js";
import * as schema from "../repositories/models/index.js";
import { installMediaPolicy } from "../repositories/StorageCapacity.js";
import { Repository } from "../repositories/Repository.js";
import { Loader } from "../loaders/Loader.js";
import { CollectionRepository } from "../repositories/CollectionRepository.js";

jest.unstable_mockModule("../infrastructure/s3/index.js", () => ({
  buildPublicUrl: () => "",
  getBucketName: () => "test",
}));

type Host = {
  run(input: unknown, context?: runtime.WorkflowExecutionContext): Promise<unknown>;
  [runtime.WORKFLOW_EXECUTION_SCOPE]<T>(args: unknown[], work: () => Promise<T>): Promise<T>;
};
/** A process exit: no later step of the worker runs, and nothing is recorded for the current one. */
class WorkerStopped extends Error {}

/**
 * Stands in for the durable engine only. Production workflows, scripts and repositories run on
 * PostgreSQL. A resumed workflow gets the recorded results of its completed steps, and a child with
 * a known identity is not executed again.
 */
class DurableEngine {
  private readonly runs = new AsyncLocalStorage<{ id: string; step: number; inside?: true }>();
  private readonly checkpoints = new Map<
    string,
    { name: string; value?: unknown; error?: unknown }
  >();
  private readonly outcomes = new Map<
    string,
    { status: string; value?: unknown; error?: unknown }
  >();
  private stopped = false;
  now = Date.now();
  /** Name of the step before which the worker exits. */
  stopBefore: string | null = null;
  onSleep: () => Promise<void> = async () => {};
  executions: string[] = [];

  reset() {
    this.forget();
    this.now = Date.now();
    this.stopBefore = null;
    this.onSleep = async () => {};
    this.stopped = false;
    this.executions = [];
  }
  /** Retention removed the history. */
  forget() {
    this.checkpoints.clear();
    this.outcomes.clear();
  }
  get workflowId() {
    return this.runs.getStore()?.id;
  }
  status(id: string) {
    return this.outcomes.get(id)?.status ?? "PENDING";
  }
  owner(id: string, status: string) {
    this.outcomes.set(id, { status });
  }
  fork(source: string, target: string) {
    for (const [key, value] of this.checkpoints) {
      if (key.startsWith(source + "/")) {
        this.checkpoints.set(target + key.slice(source.length), structuredClone(value));
      }
    }
  }
  stop(): never {
    this.stopped = true;
    throw new WorkerStopped("Worker stopped");
  }
  alive() {
    if (this.stopped) {
      throw new WorkerStopped("Worker stopped");
    }
  }

  async step<T>(name: string, work: () => Promise<T>): Promise<T> {
    const run = this.runs.getStore();
    if (!run || run.inside) {
      return work();
    }
    this.alive();
    const key = `${run.id}/${run.step++}`;
    const saved = this.checkpoints.get(key);
    if (saved) {
      expect(saved.name).toBe(name);
      if ("error" in saved) {
        throw saved.error;
      }
      return structuredClone(saved.value) as T;
    }
    if (this.stopBefore === name) {
      this.stop();
    }
    try {
      const value = await this.runs.run({ ...run, inside: true }, work);
      this.alive();
      this.checkpoints.set(key, { name, value: structuredClone(value) });
      return value;
    } catch (error) {
      if (!this.stopped) {
        this.checkpoints.set(key, { name, error });
      }
      throw error;
    }
  }

  /** Starts a workflow or resumes one that has not succeeded. */
  async run<T>(name: string, host: Host, id: string, input: unknown, context?: object): Promise<T> {
    this.stopped = false;
    if (this.outcomes.get(id)?.status !== "SUCCESS") {
      this.outcomes.delete(id);
    }
    return (await this.execute(name, host, id, input, context)) as T;
  }
  async execute(name: string, host: Host, id: string, input: unknown, context?: object) {
    const known = this.outcomes.get(id);
    if (known?.status === "SUCCESS") {
      return known.value;
    }
    if (known) {
      throw known.error;
    }
    this.executions.push(name);
    const execution = context as runtime.WorkflowExecutionContext | undefined;
    return this.runs.run({ id, step: 0 }, async () => {
      try {
        const work = () => host.run(input, execution);
        const value = await (execution
          ? host[runtime.WORKFLOW_EXECUTION_SCOPE]([input, execution], work)
          : work());
        this.alive();
        this.outcomes.set(id, { status: "SUCCESS", value });
        return value;
      } catch (error) {
        if (!this.stopped) {
          this.outcomes.set(id, { status: "ERROR", error });
        }
        throw error;
      }
    });
  }
}
const engine = new DurableEngine();
const stepDecorator =
  (kind: string) => () => (_: object, key: string, method: PropertyDescriptor) => {
    const body = method.value as (...args: unknown[]) => Promise<unknown>;
    method.value = function (...args: unknown[]) {
      return engine.step(`${kind}:${key}`, async () => body.apply(this, args));
    };
  };
const DBOS = {
  get workflowID() {
    return engine.workflowId;
  },
  now: () => engine.step("now", async () => engine.now),
  sleep: () => engine.step("sleep", () => engine.onSleep()),
  getWorkflowStatus: async (id: string) => {
    const status = engine.status(id);
    if (status === "UNAVAILABLE") {
      throw new Error("Status unavailable");
    }
    return status === "ABSENT" ? null : { status };
  },
};
// The retry helpers of the workflow runtime import the engine directly.
jest
  .spyOn(sdk.DBOS, "runStep")
  .mockImplementation((work, options) => engine.step(options!.name!, work));
jest.spyOn(sdk.DBOS, "sleep").mockImplementation(DBOS.sleep);
jest.unstable_mockModule("@dbos-inc/dbos-sdk", () => ({ ...sdk, DBOS }));
jest.unstable_mockModule("@zaytra/service-runtime", () => ({
  ...runtime,
  DBOS,
  Workflow: () => () => {},
  Policy: () => () => {},
  ChildWorkflowStep: () => () => {},
  WorkflowStep: stepDecorator("read"),
  SideEffectStep: stepDecorator("effect"),
  createTransactionalStep:
    ({ txManager }: { txManager: (self: unknown) => Repository["txManager"] }) =>
    (_: object, key: string, method: PropertyDescriptor) => {
      const body = method.value as (...args: unknown[]) => Promise<unknown>;
      method.value = function (...args: unknown[]) {
        const transaction = () => txManager(this).run(async () => body.apply(this, args));
        return engine.step(`transaction:${key}`, transaction);
      };
    },
}));

const integration = postgresTestUrl ? describe : describe.skip;
integration("Media owner closure and upload recovery", () => {
  let db: Awaited<ReturnType<typeof isolatedPostgres>>;
  beforeAll(async () => {
    db = await isolatedPostgres("media");
  }, 30000);
  afterAll(async () => {
    await db?.close();
  }, 30000);
  function media() {
    return Repository.create({
      db: drizzle(db.pool, { schema }),
      dbosDataSource: undefined as never,
    });
  }

  it("SC-mpc9 closing an owner releases references held by other services", async () => {
    const repo = await media();
    const group = (await repo.txManager.run(() =>
      repo.assetGroup.provision("project", randomUUID(), randomUUID(), randomUUID()),
    ))!;
    const file = await repo.file.create(group.id, {
      provider: "URL",
      url: "https://example.test/attached",
    });
    await repo.fileDeletionState.create(file.id);
    await db.pool.query(
      "INSERT INTO media.file_back_refs(file_id,service,entity_type,entity_id,role) VALUES($1,'catalog','product','p','image')",
      [file.id],
    );
    await repo.txManager.run(() => repo.assetGroup.closeProvision("project", group.ownerId));
    const batch = await repo.txManager.run(() =>
      new CollectionRepository(repo).closureBatch({ ...group, closing: true }),
    );
    expect(batch).toMatchObject([{ fileId: file.id }]);
    expect(await repo.fileBackRef.countByFileId(file.id)).toBe(0);
  });

  it("SC-mau3 SC-mau4 abandons a failed write and reruns a command whose file expired", async () => {
    const repo = await media();
    const { ManagedUpload } = await import("../repositories/ManagedUpload.js");
    const storage = { putObject: jest.fn(async () => ({ etag: "etag" })) };
    const upload = new ManagedUpload(repo, storage as never);
    const owner = {
      ownerType: "project" as const,
      ownerId: randomUUID(),
      organizationId: randomUUID(),
    };
    await repo.txManager.run(() =>
      installMediaPolicy(repo.txManager.getConnection(), {
        service: "media",
        scope: "organization",
        target: owner.organizationId,
        revision: 1,
        limits: {
          "media.storageBytes": { kind: "GAUGE", unit: "bytes", mode: "UNLIMITED", value: null },
          "media.maxFileBytes": { kind: "MAX", unit: "bytes", mode: "HARD", value: 1024 },
        },
      }),
    );
    await repo.bucket.ensureSystem("test-private", "local", "https://example.test");
    const link = {
      ownerType: owner.ownerType,
      ownerId: owner.ownerId,
      service: "apps",
      entityType: "app.report",
      entityId: randomUUID(),
      role: "app.report",
    };
    const stage = (expiresAt: string) =>
      upload.upload(
        owner,
        Buffer.from("report"),
        {
          origin: "GENERATED",
          access: "PRIVATE",
          privateOwner: "app",
          expiresAt,
          ext: "pdf",
          mimeType: "application/pdf",
          originalName: "report.pdf",
        },
        { key: "report", fingerprint: "fingerprint", link },
      );
    const later = () => new Date(Date.now() + 3600_000).toISOString();
    const first = await stage(new Date(Date.now() - 1000).toISOString());
    const second = await stage(later());
    expect(second.id).not.toBe(first.id);
    expect(await repo.fileBackRef.countByFileId(first.id)).toBe(0);
    expect(await repo.fileBackRef.countByFileId(second.id)).toBe(1);
    expect((await stage(later())).id).toBe(second.id);

    storage.putObject.mockRejectedValueOnce(new Error("storage timeout"));
    await expect(
      upload.upload(owner, Buffer.from("lost"), {
        origin: "GENERATED",
        access: "PRIVATE",
        privateOwner: "app",
        ext: "pdf",
        mimeType: "application/pdf",
        originalName: "lost.pdf",
      }),
    ).rejects.toThrow("storage timeout");
    const group = (await repo.assetGroup.findByOwner("project", owner.ownerId))!;
    const attempts = await db.pool.query(
      "SELECT abandoned FROM media.upload_attempt WHERE asset_group_id=$1",
      [group.id],
    );
    expect(attempts.rows).toEqual([{ abandoned: true }]);
  });
});

/** A picture of one pixel. */
const JPEG =
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
const DAY = 24 * 3600_000;
interface Emission {
  readonly event: {
    readonly eventType: string;
    readonly payload: Record<string, unknown>;
    readonly context: Record<string, unknown>;
    readonly emitKey: string;
    readonly actor?: unknown;
    readonly subject?: unknown;
    readonly audit?: unknown;
  };
  readonly identity: string;
}
integration("Media workflows on PostgreSQL", () => {
  let db: Awaited<ReturnType<typeof isolatedPostgres>>;
  let kernel: import("../kernel/Kernel.js").Kernel;
  let repo: Repository;
  let hosts: Record<string, Host>;
  let tables: string;
  let actions: import("../actions/index.js").MediaBrokerActions;

  /** Object storage: removing an absent object succeeds, as in S3. */
  const objects = new Map<string, Buffer>();
  const removed: string[] = [];
  let beforeWrite: () => void | Promise<void> = () => {};
  let beforeRemoval: () => void | Promise<void> = () => {};
  let afterRemoval: () => void = () => {};
  const storage = {
    putObject: async (_bucket: string, key: string, content: Buffer) => {
      await beforeWrite();
      objects.set(key, content);
      return { etag: "etag" };
    },
    getObject: async (_bucket: string, key: string) => Readable.from([objects.get(key)!]),
    sign: async (bucket: string, key: string, ttl: number) =>
      `https://storage.test/${bucket}/${key}?ttl=${ttl}`,
    deleteObjectOnce: async (target: { bucket: string; key: string }) =>
      storage.deleteObject(target),
    deleteObject: async ({ key }: { bucket: string; key: string }) => {
      removed.push(key);
      await beforeRemoval();
      objects.delete(key);
      afterRemoval();
    },
  };

  /** Events accepts one event per command identity and may refuse a publication. */
  const attempts: Emission[] = [];
  const events = new Map<string, Emission["event"]>();
  let refusals = 0;
  const accepted = (type: string) => [...events.values()].filter((e) => e.eventType === type);
  /** Verified organizations of the projects, as IAM knows them. */
  const owners = new Map<string, string>();
  const broker = {
    serviceName: "media",
    getWorkflowRegistry: () => ({}),
    call: async (_action: string, { projectId }: { projectId: string }) => ({
      organizationId: owners.get(projectId) ?? null,
    }),
    completeScheduledTask: async (run: ScheduledTaskRun) => {
      engine.alive();
      await engine.step("complete", async () => scheduled.complete(run));
    },
    startScheduledWorkflow: (
      name: string,
      options: ScheduledTaskOptions & { input: (run: ScheduledTaskRun) => unknown },
    ) =>
      scheduled.start(name, { ...options, now: engine.now }, async (run) => {
        await engine.run(name, hosts[name]!, run.workflowId, options.input(run));
      }),
    runWorkflow: async (
      name: string,
      input: unknown,
      idempotency: runtime.IdempotencyContext,
      options?: { workflowContext?: object },
    ) => {
      engine.alive();
      const identity = runtime.buildIdempotencyKey(name, idempotency);
      if (name !== "events.emit") {
        return engine.execute(name, hosts[name]!, identity, input, options?.workflowContext);
      }
      const event = input as Emission["event"];
      attempts.push({ event, identity });
      if (refusals) {
        refusals--;
        throw new Error("Events is unavailable");
      }
      events.set(identity, events.get(identity) ?? event);
      return { eventId: identity, status: "pending" };
    },
    startWorkflow: async (
      name: string,
      input: unknown,
      idempotency: runtime.IdempotencyContext,
      options: { workflowContext: object },
    ) => {
      const identity = runtime.buildIdempotencyKey(name, idempotency);
      await engine.execute(name, hosts[name]!, identity, input, options.workflowContext);
    },
  };
  let scheduled: ScheduledTaskRuns;

  beforeAll(async () => {
    Logger.overrideLogger(false);
    for (const { eventType, ...policy } of runtimeDeclaration.contributions?.auditContracts ?? []) {
      registerAuditContract(eventType, { service: runtimeDeclaration.service, ...policy });
    }
    db = await isolatedPostgres("media");
    await initializeRuntimeStorage(db.pool);
    scheduled = new ScheduledTaskRuns(db.pool);
    const { rows } = await db.pool.query<{ name: string }>(
      "SELECT 'media.' || quote_ident(tablename) AS name FROM pg_tables WHERE schemaname='media' AND tablename<>'pgmigrations'",
    );
    tables = rows.map((row) => row.name).join(",");
    const { Kernel } = await import("../kernel/Kernel.js");
    kernel = await Kernel.create(
      broker as never,
      {} as never,
      db.pool as never,
      undefined as never,
      storage as never,
    );
    repo = kernel.repository;
    const workflows = await import("../workflows/index.js");
    hosts = Object.fromEntries(
      Object.entries({
        "media.fileHardDelete": workflows.FileHardDeleteWorkflow,
        "media.fileDeleteCleanup": workflows.FileDeleteCleanupWorkflow,
        "media.fileDelete": workflows.FileDeleteWorkflow,
        "media.fileUpdate": workflows.FileUpdateWorkflow,
        "media.fileCreateExternal": workflows.FileCreateExternalWorkflow,
        "media.fileGarbageCollectorGlobal": workflows.FileGarbageCollectorGlobalWorkflow,
        "media.fileUploadFromUrl": workflows.FileUploadFromUrlWorkflow,
        "media.fileUploadFromUrlItem": workflows.FileUploadFromUrlItemWorkflow,
        "media.bucketCreate": workflows.BucketCreateWorkflow,
        "media.cdnConfigurationCreate": workflows.CdnConfigurationCreateWorkflow,
        "media.cdnConfigurationDelete": workflows.CdnConfigurationDeleteWorkflow,
      }).map(([name, Workflow]) => [name, new Workflow(broker as never, kernel) as never]),
    );
    const { MediaBrokerActions } = await import("../actions/index.js");
    actions = new MediaBrokerActions(broker as never, kernel);
  }, 30000);
  beforeEach(async () => {
    await db.pool.query(`TRUNCATE ${tables},workflow_runtime.scheduled_task_run CASCADE`);
    engine.reset();
    objects.clear();
    events.clear();
    owners.clear();
    removed.length = 0;
    attempts.length = 0;
    refusals = 0;
    beforeWrite = () => {};
    beforeRemoval = () => {};
    afterRemoval = () => {};
  });
  afterAll(async () => {
    await kernel?.close();
    await db?.close();
    Logger.overrideLogger(["log", "warn", "error"]);
  });

  interface Context {
    projectId: string;
    organizationId: string;
    userId: string;
  }
  const newContext = (organizationId = randomUUID()): Context => ({
    projectId: randomUUID(),
    organizationId,
    userId: randomUUID(),
  });
  function execution(input: unknown, commandId: string = randomUUID()) {
    const { context } = input as { context: Context };
    return {
      callerService: "media",
      scope: {
        kind: "organization",
        instanceId: "instance",
        organizationId: context.organizationId,
        projectId: context.projectId,
      },
      authorization: { subject: context.userId, admittedAt: Date.now() },
      commandId,
      requestHash: "hash",
    };
  }
  /** Runs an admitted command; the same command ID stands for the same accepted command. */
  const command = <T>(name: string, commandId: string, input: { context: Context }) =>
    engine.run<T>(name, hosts[name]!, commandId, input, execution(input, commandId));
  const collect = (id: string = randomUUID()) =>
    engine.run<Record<string, number>>(
      "media.fileGarbageCollectorGlobal",
      hosts["media.fileGarbageCollectorGlobal"]!,
      id,
      { run: { task: "gc", scope: "global", bucket: id, attempt: 1, workflowId: id } },
    );
  async function hardDelete(fileId: string, id: string = randomUUID()) {
    const file = (await repo.file.findAnyById(fileId))!;
    const { organizationId } = (await repo.assetGroup.findById(file.assetGroupId))!;
    const { generation } = (await repo.fileDeletionState.findByFileId(fileId))!;
    const input = { fileId, generation, context: { organizationId } };
    const context = { scope: { kind: "organization", organizationId } };
    const run = () =>
      engine.run<{ deleted: boolean; skipped?: string }>(
        "media.fileHardDelete",
        hosts["media.fileHardDelete"]!,
        id,
        input,
        context,
      );
    return { id, run };
  }

  async function library(context = newContext()) {
    const group = (await repo.txManager.run(() =>
      repo.assetGroup.provision("project", context.projectId, randomUUID(), context.organizationId),
    ))!;
    owners.set(context.projectId, context.organizationId);
    return { context, group };
  }
  type Group = Awaited<ReturnType<typeof library>>["group"];
  async function stored(group: Group, input: object = {}) {
    const bucket =
      (await repo.bucket.findByBucketName("library")) ??
      (await repo.bucket.create(null, { bucketName: "library" }))!;
    const file = await repo.file.create(group.id, {
      provider: "S3",
      url: "https://example.test/object",
      ...input,
    });
    await repo.fileDeletionState.create(file.id);
    await repo.s3Object.create(group.id, {
      fileId: file.id,
      bucketId: bucket.id,
      objectKey: file.id,
      storageClass: "STANDARD",
    });
    objects.set(file.id, Buffer.from("content"));
    return file;
  }
  async function trash(fileId: string, days = 1) {
    await repo.fileDeletionState.softDeleteIfEligible(fileId);
    await repo.file.softDelete(fileId, fromEpochMilliseconds(engine.now - days * DAY));
  }
  const state = async (fileId: string) => (await repo.fileDeletionState.findByFileId(fileId))!;
  const count = async (table: string, where = "true", values: unknown[] = []) =>
    Number(
      (await db.pool.query(`SELECT count(*) FROM media.${table} WHERE ${where}`, values)).rows[0]
        .count,
    );
  /** PostgreSQL refuses the statement until the returned function removes the trigger. */
  async function refuse(table: string, operation: string) {
    await db.pool.query(`CREATE OR REPLACE FUNCTION media.test_refusal() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused by the test'; END $$`);
    await db.pool.query(`CREATE TRIGGER test_refusal BEFORE ${operation} ON media.${table}
      FOR EACH ROW EXECUTE FUNCTION media.test_refusal()`);
    return () => db.pool.query(`DROP TRIGGER test_refusal ON media.${table}`);
  }
  const link = (fileId: string) =>
    db.pool.query(
      "INSERT INTO media.file_back_refs(file_id,service,entity_type,entity_id,role) VALUES($1,'catalog','product','secret-product','image')",
      [fileId],
    );

  const fields = (altText: string) => ({
    type: "fields",
    params: { altText },
    meta: { fieldPrefix: ["operations", "fields"] },
  });
  const lifecycle = (action: string) => ({
    type: "lifecycle",
    action,
    meta: { fieldPrefix: ["operations", "lifecycle"] },
  });
  const restore = lifecycle("restore");
  const clearError = lifecycle("clearError");
  /** The claim of a stopped worker becomes old enough for the collector. */
  const expireClaim = (fileId: string) =>
    db.pool.query(
      "UPDATE media.file_deletion_states SET deleting_started_at=now()-interval '7 hours' WHERE file_id=$1",
      [fileId],
    );

  const report = {
    origin: "UPLOAD" as const,
    ext: "pdf",
    mimeType: "application/pdf",
    originalName: "report.pdf",
  };
  const projectOwner = ({ projectId, organizationId }: Context) => ({
    ownerType: "project" as const,
    ownerId: projectId,
    organizationId,
  });
  async function managedUpload() {
    const { ManagedUpload } = await import("../repositories/ManagedUpload.js");
    return new ManagedUpload(repo, storage as never);
  }
  async function allowUploads(organizationId: string) {
    await repo.txManager.run(() =>
      installMediaPolicy(repo.txManager.getConnection(), {
        service: "media",
        scope: "organization",
        target: organizationId,
        revision: 1,
        limits: {
          "media.storageBytes": { kind: "GAUGE", unit: "bytes", mode: "UNLIMITED", value: null },
          "media.maxFileBytes": { kind: "MAX", unit: "bytes", mode: "HARD", value: 32 * 1024 ** 2 },
        },
      }),
    );
    for (const name of ["test", "test-private"]) {
      await repo.bucket.ensureSystem(name, "local", "https://example.test");
    }
  }
  /** An installed App calling the broker actions. */
  async function application() {
    const { context } = await library();
    await allowUploads(context.organizationId);
    const role = "invoices.report";
    const entityRef = { service: "apps", entityType: "invoice", entityId: "invoice-1" };
    const owner = { type: "project" as const, id: context.projectId };
    const scopes = [
      "media.uploadGeneratedFile",
      "media.readPrivateOwnedFile",
      "media.getPrivateOwnedFileUrl",
    ];
    const caller = {
      caller: { kind: "action", service: "apps" },
      app: {
        organizationId: context.organizationId,
        projectId: context.projectId,
        appCode: "invoices",
        installationId: randomUUID(),
        grantedScopes: scopes,
      },
    } as never;
    const target = (fileId: string) => ({ fileId, owner, role, entityRef });
    return {
      context,
      role,
      entityRef,
      scopes,
      upload: (input: object) =>
        actions.uploadGeneratedFile(
          {
            owner,
            entityRef,
            role,
            filename: "report.pdf",
            mimeType: "application/pdf",
            contentBase64: Buffer.from("report").toString("base64"),
            idempotencyKey: "report",
            ...input,
          },
          caller,
        ),
      read: (fileId: string) => actions.readPrivateOwnedFile(target(fileId), caller),
      url: (fileId: string) => actions.getPrivateOwnedFileUrl(target(fileId), caller),
    };
  }
  /** A resolver of one Admin API request. */
  async function resolvers(context: Context, services: object = {}) {
    const { getResolverRegistry } = await import("../resolvers/admin/ResolverRegistry.js");
    return getResolverRegistry({
      requestId: "request",
      requestTimestamp: 1,
      loaders: new Loader(repo, context),
      hasProject: true,
      project: { id: context.projectId, organizationId: context.organizationId },
      hasUser: true,
      user: { id: context.userId },
      ...services,
    } as never);
  }

  describe("hard deletion", () => {
    it("SC-hd3p SC-hd8p a claimed file is deleted, and a resumed worker joins the started cleanup", async () => {
      const { group } = await library();
      const file = await stored(group);
      await trash(file.id);
      const { run } = await hardDelete(file.id);

      engine.stopBefore = "effect:remove";
      await expect(run()).rejects.toThrow(WorkerStopped);
      const claimed = await state(file.id);
      expect(claimed.deletionState).toBe("DELETING");
      expect(claimed.deletingStartedAt).not.toBeNull();
      expect(removed).toEqual([]);

      engine.stopBefore = "transaction:acknowledge";
      await expect(run()).rejects.toThrow(WorkerStopped);
      expect(removed).toEqual([file.id]);
      expect(await repo.file.findAnyById(file.id)).toBeNull();
      expect(await count("deletion_receipt", "accepted_at IS NULL")).toBe(1);

      engine.stopBefore = null;
      expect(await run()).toEqual({ deleted: true });
      expect(await count("deletion_receipt", "accepted_at IS NOT NULL")).toBe(1);
      expect(engine.executions.filter((name) => name === "media.fileDeleteCleanup")).toHaveLength(
        1,
      );
      expect(attempts.filter(({ event }) => event.eventType === "fileHardDeleted")).toHaveLength(1);
      expect(removed).toEqual([file.id]);
    });

    it("SC-hd3q of two concurrent deletions only one reaches the storage", async () => {
      const { group } = await library();
      const file = await stored(group);
      await trash(file.id);
      const runs = [(await hardDelete(file.id)).run(), (await hardDelete(file.id)).run()];
      // The winner stays inside the storage call until the other deletion has ended.
      beforeRemoval = async () => {
        await Promise.race(runs);
      };
      const results = await Promise.all(runs);
      expect(results).toHaveLength(2);
      expect(results).toContainEqual({ deleted: true });
      expect(results).toContainEqual({ deleted: false, skipped: "busy" });
      expect(removed).toEqual([file.id]);
    });

    it("SC-hd1c the collector and an explicit deletion remove the object once", async () => {
      const { context, group } = await library();
      const file = await stored(group);
      await trash(file.id, 31);
      let release = () => {};
      let reached = () => {};
      const removing = new Promise<void>((resolve) => {
        reached = resolve;
      });
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      beforeRemoval = async () => {
        reached();
        await held;
      };
      const collection = collect();
      await removing;
      const explicit = await command<{ deletedFileId: string | null; userErrors: object[] }>(
        "media.fileDelete",
        randomUUID(),
        { fileId: file.id, permanent: true, context } as never,
      );
      release();
      expect(explicit).toMatchObject({
        deletedFileId: null,
        userErrors: [{ code: "FILE_BEING_DELETED" }],
      });
      expect(await collection).toMatchObject({ deleted: 1, failed: 0 });
      expect(removed).toEqual([file.id]);
      expect(accepted("fileHardDeleted")).toHaveLength(1);
    });

    it("SC-hd3r a worker whose lock was reset keeps the file and its object", async () => {
      const { group } = await library();
      const file = await stored(group);
      await trash(file.id);
      const { id, run } = await hardDelete(file.id);
      engine.stopBefore = "effect:remove";
      await expect(run()).rejects.toThrow(WorkerStopped);
      engine.stopBefore = null;
      engine.owner(id, "ERROR");
      engine.now += 7 * 3600_000;
      expect(await collect()).toMatchObject({ stuckReset: 1, deleted: 0 });
      expect(await state(file.id)).toMatchObject({
        deletionState: "SOFT_DELETED",
        deletingStartedAt: null,
      });

      expect(await run()).toEqual({ deleted: false, skipped: "lock_lost" });
      expect(removed).toEqual([]);
      expect(objects.has(file.id)).toBe(true);
      expect(await repo.file.findAnyById(file.id)).not.toBeNull();
    });

    it("SC-hd4f SC-hd4g keeps a used source and deletes a main file without its sources", async () => {
      const { context, group } = await library();
      const main = await stored(group);
      const source = await stored(group);
      await db.pool.query(
        "INSERT INTO media.media_sources(media_file_id,source_file_id,kind,format) VALUES($1,$2,'video','mp4')",
        [main.id, source.id],
      );
      await trash(source.id, 31);
      expect(await (await hardDelete(source.id)).run()).toEqual({
        deleted: false,
        skipped: "in_use",
      });
      expect(await state(source.id)).toMatchObject({
        deletionState: "SOFT_DELETED",
        deletionErrorCode: "FATAL",
      });
      engine.now += DAY;
      expect(await collect()).toMatchObject({ attempted: 0, deleted: 0 });
      expect(objects.has(source.id)).toBe(true);

      await trash(main.id);
      expect(await (await hardDelete(main.id)).run()).toEqual({ deleted: true });
      expect(await repo.file.findAnyById(main.id)).toBeNull();
      expect(await count("media_sources")).toBe(0);
      expect(await repo.file.findAnyById(source.id)).not.toBeNull();
      expect(removed).toEqual([main.id]);

      // The link is gone, but the collector still waits for the error to be cleared.
      expect(await collect()).toMatchObject({ attempted: 0, deleted: 0 });
      await command("media.fileUpdate", randomUUID(), {
        fileId: source.id,
        operations: [clearError],
        context,
      } as never);
      expect(await collect()).toMatchObject({ attempted: 1, deleted: 1 });
    });

    it("SC-hd4h a file used by another service is kept without naming the entity", async () => {
      const { group } = await library();
      const file = await stored(group);
      await trash(file.id);
      await link(file.id);
      const result = await (await hardDelete(file.id)).run();
      expect(result).toEqual({ deleted: false, skipped: "in_use" });
      const kept = await state(file.id);
      expect(kept).toMatchObject({
        deletionState: "SOFT_DELETED",
        deletionErrorCode: "FATAL",
        lastDeletionError: "FILE_IN_USE",
      });
      expect(JSON.stringify([result, kept])).not.toContain("secret-product");
      expect(removed).toEqual([]);
      expect(await repo.file.findAnyById(file.id)).not.toBeNull();
    });

    it("SC-hd6t a rolled back transaction after the object removal is completed later", async () => {
      const { group } = await library();
      const file = await stored(group);
      await trash(file.id);
      const { run } = await hardDelete(file.id);
      const accept = await refuse("deletion_receipt", "INSERT");
      try {
        await expect(run()).rejects.toThrow();
      } finally {
        await accept();
      }
      expect(objects.has(file.id)).toBe(false);
      for (const table of ["files", "s3_objects", "file_deletion_states"]) {
        expect(await count(table)).toBe(1);
      }
      expect(events.size).toBe(0);

      await expireClaim(file.id);
      expect(await collect()).toMatchObject({ deleted: 1, failed: 0 });
      expect(removed).toEqual([file.id, file.id]);
      for (const table of ["files", "s3_objects", "file_deletion_states"]) {
        expect(await count(table)).toBe(0);
      }
      expect(accepted("fileHardDeleted")).toHaveLength(1);
    });
  });

  describe("garbage collection", () => {
    it("SC-gc0j SC-gc0m a slot is collected once, even after its history is removed", async () => {
      const { FileGarbageCollectorScheduler } =
        await import("../scheduled/FileGarbageCollectorScheduler.js");
      const { group } = await library();
      const tick = () =>
        new FileGarbageCollectorScheduler(broker as never).handleGarbageCollection();
      const collections = () =>
        engine.executions.filter((name) => name === "media.fileGarbageCollectorGlobal").length;
      engine.now = Date.parse("2026-01-10T10:20:00Z");
      const first = await stored(group);
      await trash(first.id, 31);
      await Promise.all([tick(), tick()]);
      expect(collections()).toBe(1);
      expect(removed).toEqual([first.id]);

      const second = await stored(group);
      await trash(second.id, 31);
      engine.forget();
      // An expired lease would give a slot that is not marked as done to the next attempt.
      await db.pool.query(
        "UPDATE workflow_runtime.scheduled_task_run SET lease_until=now()-interval '1 minute'",
      );
      await tick();
      expect(collections()).toBe(1);
      expect(removed).toEqual([first.id]);

      engine.now += 3600_000;
      await tick();
      expect(collections()).toBe(2);
      expect(removed).toEqual([first.id, second.id]);
    });

    it("SC-gc2w a resumed run keeps the original time snapshot", async () => {
      const { group } = await library();
      const due = await stored(group);
      const almost = await stored(group);
      await trash(due.id, 31);
      await trash(almost.id, 30 - 1 / 24);
      const id = randomUUID();
      engine.stopBefore = "read:reservations";
      await expect(collect(id)).rejects.toThrow(WorkerStopped);
      engine.stopBefore = null;
      engine.now += 4 * 3600_000;
      expect(await collect(id)).toMatchObject({ deleted: 1 });
      expect(removed).toEqual([due.id]);
      expect(await collect()).toMatchObject({ deleted: 1 });
      expect(removed).toEqual([due.id, almost.id]);
    });

    it("SC-gc3p a stuck deletion returns to the trash until a new cooldown expires", async () => {
      const { group } = await library();
      const file = await stored(group);
      await trash(file.id, 31);
      const { id, run } = await hardDelete(file.id);
      engine.stopBefore = "effect:remove";
      await expect(run()).rejects.toThrow(WorkerStopped);
      engine.stopBefore = null;
      engine.owner(id, "ERROR");
      await expireClaim(file.id);

      expect(await collect()).toMatchObject({ stuckReset: 1, attempted: 0 });
      const reset = await state(file.id);
      expect(reset).toMatchObject({
        deletionState: "SOFT_DELETED",
        deletionErrorCode: "RETRYABLE",
      });
      expect(reset.failedAt).not.toBeNull();
      engine.now += 5 * 3600_000;
      expect(await collect()).toMatchObject({ attempted: 0 });
      expect(removed).toEqual([]);
      engine.now += 2 * 3600_000;
      expect(await collect()).toMatchObject({ deleted: 1 });
      expect(removed).toEqual([file.id]);
    });

    it("SC-md11 reclaims a missing history record only beyond the exact cutoff", async () => {
      const { group } = await library();
      const file = await stored(group);
      await trash(file.id, 31);
      const { id, run } = await hardDelete(file.id);
      engine.stopBefore = "effect:remove";
      await expect(run()).rejects.toThrow(WorkerStopped);
      engine.stopBefore = null;
      const at = new Date(engine.now).toISOString();
      await db.pool.query(
        "UPDATE media.file_deletion_states SET deleting_started_at=$2::timestamptz-interval '6 hours' WHERE file_id=$1",
        [file.id, at],
      );
      engine.owner(id, "ABSENT");
      expect(await collect()).toMatchObject({ stuckReset: 0 });
      await db.pool.query(
        "UPDATE media.file_deletion_states SET deleting_started_at=deleting_started_at-interval '1 microsecond' WHERE file_id=$1",
        [file.id],
      );
      for (const status of [
        "PENDING",
        "ENQUEUED",
        "DELAYED",
        "CANCELLED",
        "MAX_RECOVERY_ATTEMPTS_EXCEEDED",
        "UNAVAILABLE",
        "OTHER",
      ]) {
        engine.owner(id, status);
        expect(await collect()).toMatchObject({ stuckReset: 0 });
        expect((await state(file.id)).deletionState).toBe("DELETING");
      }
      engine.owner(id, "ABSENT");
      expect(await collect()).toMatchObject({ stuckReset: 1, attempted: 0 });
      expect(await state(file.id)).toMatchObject({
        deletionErrorCode: "RETRYABLE",
        deletionState: "SOFT_DELETED",
      });
      expect(removed).toEqual([]);
    });

    it.each(["renew", "replace", "ambiguous"])(
      "SC-md15 checks authority after a durable delay (%s)",
      async (mode) => {
        const { group } = await library();
        const file = await stored(group);
        await trash(file.id, 31);
        const { run } = await hardDelete(file.id);
        const authorizations: (string | null)[] = [];
        beforeRemoval = async () => {
          const current = await state(file.id);
          expect(current.storagePending).toBe(true);
          authorizations.push(current.storageRequestId);
          if (mode === "ambiguous" || authorizations.length === 1) {
            let code = "SlowDown";
            if (mode === "ambiguous") {
              code = authorizations.length === 1 ? "AmbiguousServiceUnavailable" : "AccessDenied";
            }
            throw Object.assign(new Error("rejected"), { code });
          }
        };
        engine.onSleep = async () => {
          if (mode === "replace") {
            await db.pool.query(
              "UPDATE media.file_deletion_states SET attempt_id=gen_random_uuid(), workflow_id='other' WHERE file_id=$1",
              [file.id],
            );
          }
        };
        if (mode === "renew") {
          expect(await run()).toEqual({ deleted: true });
          expect(removed).toEqual([file.id, file.id]);
          expect(authorizations).toEqual([expect.any(String), expect.any(String)]);
          expect(authorizations[0]).not.toBe(authorizations[1]);
        } else if (mode === "replace") {
          expect(await run()).toEqual({ deleted: false, skipped: "lock_lost" });
          expect(removed).toEqual([file.id]);
          expect((await state(file.id)).workflowId).toBe("other");
        } else {
          await expect(run()).rejects.toThrow("MEDIA_STORAGE_DELETE_REJECTED");
          expect(authorizations).toEqual([expect.any(String), null]);
          expect(await state(file.id)).toMatchObject({
            deletionState: "DELETING",
            storagePending: true,
          });
          expect(await repo.fileDeletionState.restore(file.id)).toMatchObject({ success: false });
        }
      },
    );

    it.each(["restore", "failure"])(
      "SC-md16 rechecks the selected trash after %s",
      async (change) => {
        const { group, context } = await library();
        const file = await stored(group);
        await trash(file.id, 31);
        const id = randomUUID();
        engine.stopBefore = "read:unresolvedOwners";
        await expect(collect(id)).rejects.toThrow(WorkerStopped);
        engine.stopBefore = null;
        const { generation } = await state(file.id);
        if (change === "restore") {
          await command("media.fileUpdate", randomUUID(), {
            fileId: file.id,
            operations: [restore],
            context,
          } as never);
          await trash(file.id, 31);
          expect((await state(file.id)).generation).not.toBe(generation);
        } else {
          const claim = await repo.fileDeletionState.claim(file.id, generation, "explicit");
          expect(await repo.fileDeletionState.failClaim(claim!, "transient", "RETRYABLE")).toBe(
            true,
          );
        }
        expect(await collect(id)).toMatchObject({ skipped: 1, deleted: 0 });
        expect(removed).toEqual([]);
        expect((await state(file.id)).deletionState).toBe("SOFT_DELETED");
      },
    );

    it.each(["link", "linkMany", "preview", "source"])(
      "SC-md18 serializes both orders of a %s race with removal",
      async (kind) => {
        const { group, context } = await library();
        const parent = await stored(group);
        for (const deletionFirst of [true, false]) {
          const file = await stored(group, { mediaType: "IMAGE" });
          const target = {
            ownerType: "project" as const,
            ownerId: group.ownerId,
            service: "catalog",
            entityType: "product",
            entityId: randomUUID(),
          };
          const item = { fileId: file.id, role: "image" };
          const attach = async () => {
            if (kind === "link") {
              return (await repo.fileBackRef.link({ ...target, ...item })).inserted;
            }
            if (kind === "linkMany") {
              return (
                (await repo.fileBackRef.linkMany({ ...target, items: [item] })).linkedCount === 1
              );
            }
            const operation =
              kind === "preview"
                ? { ...fields("poster"), params: { previewFileId: file.id } }
                : {
                    type: "sourceCreate",
                    sourceFileId: file.id,
                    values: { kind: "video", format: "mp4" },
                    meta: { fieldPrefix: ["operations", "sources", "0"] },
                  };
            const result = await command<{ operationResults: { applied: boolean }[] }>(
              "media.fileUpdate",
              randomUUID(),
              { fileId: parent.id, operations: [operation], context } as never,
            );
            return result.operationResults[0]!.applied;
          };
          const remove = async () => (await moveToTrash(repo, file.id, true)).ok;
          const second = await contend(
            db.pool,
            repo.txManager as never,
            deletionFirst ? remove : attach,
            deletionFirst ? attach : remove,
            false,
          );
          expect(second).toBe(false);
          expect((await state(file.id)).deletionState).toBe(
            deletionFirst ? "SOFT_DELETED" : "ACTIVE",
          );
          expect((await repo.fileBackRef.activeUsage(file.id)).length > 0).toBe(!deletionFirst);
        }
      },
      20000,
    );

    it("SC-md12 a fork cannot use a checkpointed claim", async () => {
      const { group } = await library();
      const file = await stored(group);
      await trash(file.id, 31);
      const { id, run } = await hardDelete(file.id);
      engine.stopBefore = "effect:remove";
      await expect(run()).rejects.toThrow(WorkerStopped);
      engine.stopBefore = null;
      const fork = await hardDelete(file.id);
      engine.fork(id, fork.id);
      expect(await fork.run()).toEqual({ deleted: false, skipped: "lock_lost" });
      expect(removed).toEqual([]);
      expect((await state(file.id)).workflowId).toBe(id);
      expect(await run()).toEqual({ deleted: true });
    });

    it("SC-md13 makes progress beyond 1000 skipped owners tied on microseconds", async () => {
      const { group } = await library();
      const { rows } = await db.pool.query(
        `WITH created AS (
           INSERT INTO media.files(id,asset_group_id,provider,origin,url,deleted_at)
           SELECT gen_random_uuid(),$1,'URL','EXTERNAL','https://example.test/'||n,now() FROM generate_series(1,1001) n
           RETURNING id)
         INSERT INTO media.file_deletion_states(file_id,deletion_state,deleting_started_at,attempt_id,workflow_id)
         SELECT id,'DELETING','2020-01-01T10:00:00.123456Z',
           gen_random_uuid(),'still-live' FROM created RETURNING file_id`,
        [group.id],
      );
      const ids = rows.map(({ file_id }) => file_id as string).sort();
      const last = ids[1000]!;
      await db.pool.query(
        "UPDATE media.file_deletion_states SET workflow_id='forgotten' WHERE file_id=$1",
        [last],
      );
      engine.owner("forgotten", "ABSENT");
      const first = randomUUID();
      engine.stopBefore = "transaction:advanceScan";
      await expect(collect(first)).rejects.toThrow(WorkerStopped);
      engine.stopBefore = null;
      expect(await collect(first)).toMatchObject({ stuckReset: 0 });
      const cursor = await new CollectionRepository(repo).scanPosition();
      expect(cursor).toMatchObject({ fileId: ids[999], stamp: "2020-01-01T10:00:00.123456Z" });
      expect(await collect()).toMatchObject({ stuckReset: 1 });
      expect((await state(last)).deletionState).toBe("SOFT_DELETED");
      const fresh = new CollectionRepository(repo);
      expect(
        await fresh.advanceScan(cursor.revision, { fileId: ids[1]!, stamp: cursor.stamp! }),
      ).toBeNull();
      expect(await fresh.scanPosition()).toMatchObject({ fileId: null, stamp: null });
    }, 60000);

    it("SC-gc3r one run resets the 1000 oldest stuck deletions", async () => {
      const { group } = await library();
      await db.pool.query(
        `WITH created AS (
           INSERT INTO media.files(id,asset_group_id,provider,origin,url,deleted_at)
           SELECT gen_random_uuid(),$1,'URL','EXTERNAL','https://example.test/'||n,now() FROM generate_series(1,1003) n
           RETURNING id,url)
         INSERT INTO media.file_deletion_states(file_id,deletion_state,deleting_started_at,attempt_id,workflow_id)
         SELECT id,'DELETING',now()-interval '10 hours'+split_part(url,'/',4)::int*interval '1 second',
           gen_random_uuid(),'stopped' FROM created`,
        [group.id],
      );
      engine.owner("stopped", "ERROR");
      expect(await collect()).toMatchObject({ stuckReset: 1000 });
      const { rows } = await db.pool.query(
        `SELECT split_part(f.url,'/',4)::int AS n FROM media.file_deletion_states d
         JOIN media.files f ON f.id=d.file_id WHERE d.deletion_state='DELETING' ORDER BY n`,
      );
      expect(rows.map((row) => row.n)).toEqual([1001, 1002, 1003]);
      expect(await collect()).toMatchObject({ stuckReset: 3 });
    }, 60000);

    it("SC-gc5y candidates without a verified organization do not block the ones after them", async () => {
      const unknown = await library();
      owners.delete(unknown.context.projectId);
      const oldest = [];
      for (let index = 0; index < 100; index++) {
        const file = await stored(unknown.group);
        await trash(file.id, 40);
        oldest.push(file.id);
      }
      const { group } = await library();
      const next = await stored(group);
      await trash(next.id, 31);

      expect(await collect()).toMatchObject({ skipped: 100, deleted: 1, failed: 0 });
      expect(removed).toEqual([next.id]);
      expect(
        await count(
          "file_deletion_states",
          "deletion_state='SOFT_DELETED' AND deletion_error_code='RETRYABLE' AND failed_at IS NOT NULL",
        ),
      ).toBe(100);

      owners.set(unknown.context.projectId, unknown.context.organizationId);
      expect(await collect()).toMatchObject({ attempted: 0 });
      engine.now += 7 * 3600_000;
      expect(await collect()).toMatchObject({ deleted: 100 });
      expect(new Set(removed)).toEqual(new Set([next.id, ...oldest]));
    }, 60000);

    it("SC-mgc8 an attached expired document is unreadable and is collected after its release", async () => {
      const app = await application();
      const { fileId } = await app.upload({
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      });
      expect((await app.read(fileId!)).contentBase64).not.toBeNull();
      await db.pool.query(
        "UPDATE media.files SET expires_at=now()-interval '1 minute' WHERE id=$1",
        [fileId],
      );
      expect(await app.read(fileId!)).toEqual({ contentBase64: null });
      expect(await collect()).toMatchObject({ attempted: 0 });
      expect(objects.size).toBe(1);

      await actions.fileUnlink({ fileId: fileId!, role: app.role, entityRef: app.entityRef });
      expect(await collect()).toMatchObject({ deleted: 1 });
      expect(objects.size).toBe(0);
      expect(await repo.file.findAnyById(fileId!)).toBeNull();
      expect(accepted("fileHardDeleted")).toHaveLength(1);
    });

    it("SC-mgc9 an interrupted removal cannot be restored and is finished at the same address", async () => {
      const { context, group } = await library();
      const file = await stored(group);
      await trash(file.id, 31);
      afterRemoval = () => engine.stop();
      const { id, run } = await hardDelete(file.id);
      await expect(run()).rejects.toThrow(WorkerStopped);
      afterRemoval = () => {};
      const restored = await command("media.fileUpdate", randomUUID(), {
        fileId: file.id,
        operations: [restore],
        context,
      } as never);
      expect(restored).toMatchObject({ operationResults: [{ applied: false }] });
      expect((await state(file.id)).deletionState).toBe("DELETING");

      engine.owner(id, "CANCELLED");
      await expireClaim(file.id);
      expect(await collect()).toMatchObject({ stuckReset: 0, deleted: 0 });
      expect(removed).toEqual([file.id]);
      engine.owner(id, "ABSENT");
      expect(await collect()).toMatchObject({ stuckReset: 0, deleted: 1 });
      expect(removed).toEqual([file.id, file.id]);
      expect(await repo.file.findAnyById(file.id)).toBeNull();
      expect(await count("deletion_receipt", "accepted_at IS NOT NULL")).toBe(1);
      await collect();
      expect(attempts.filter(({ event }) => event.eventType === "fileHardDeleted")).toHaveLength(1);
    });
  });

  describe("file commands", () => {
    it.each(["files", "file_deletion_states"])(
      "SC-fd3r a failed write to %s leaves the file outside the trash",
      async (table) => {
        const { context, group } = await library();
        const file = await stored(group);
        const input = { fileId: file.id, permanent: false, context };
        const accept = await refuse(table, "UPDATE");
        try {
          await expect(command("media.fileDelete", randomUUID(), input)).rejects.toThrow();
        } finally {
          await accept();
        }
        expect((await repo.file.findAnyById(file.id))!.deletedAt).toBeNull();
        expect((await state(file.id)).deletionState).toBe("ACTIVE");
        expect(await count("command_result")).toBe(0);
        expect(events.size).toBe(0);
        await command("media.fileDelete", randomUUID(), input);
        expect((await state(file.id)).deletionState).toBe("SOFT_DELETED");
      },
    );

    it("SC-fd4h a retryable storage error keeps the file in the trash", async () => {
      const { context, group } = await library();
      const file = await stored(group);
      const id = randomUUID();
      const input = { fileId: file.id, permanent: true, context };
      beforeRemoval = () => {
        throw Object.assign(new Error("Slow down"), { code: "SlowDown" });
      };
      await expect(command("media.fileDelete", id, input)).rejects.toThrow();
      const deletedAt = (await repo.file.findAnyById(file.id))!.deletedAt;
      expect(deletedAt).not.toBeNull();
      expect(await state(file.id)).toMatchObject({
        deletionState: "SOFT_DELETED",
        deletionErrorCode: "RETRYABLE",
      });
      expect(objects.has(file.id)).toBe(true);

      beforeRemoval = () => {};
      // Only the stored command result is left to prevent a second soft deletion.
      engine.forget();
      expect(await command("media.fileDelete", id, input)).toMatchObject({
        deletedFileId: file.id,
        userErrors: [],
      });
      expect(attempts.filter(({ event }) => event.eventType === "fileDeleted")).toHaveLength(1);
      expect(await repo.file.findAnyById(file.id)).toBeNull();
    });

    it("SC-fu2y an unsupported operation fails without a write or an event", async () => {
      const { context, group } = await library();
      const file = await stored(group, { altText: "before" });
      const before = await repo.file.findAnyById(file.id);
      await expect(
        command("media.fileUpdate", randomUUID(), {
          fileId: file.id,
          operations: [{ type: "archive", params: { altText: "after" }, meta: fields("").meta }],
          context,
        } as never),
      ).rejects.toThrow("archive");
      expect(await repo.file.findAnyById(file.id)).toEqual(before);
      expect(attempts).toEqual([]);
    });

    it("SC-fu3q a restore makes the next operation of the batch applicable", async () => {
      const { context, group } = await library();
      const file = await stored(group);
      await trash(file.id);
      const result = await command("media.fileUpdate", randomUUID(), {
        fileId: file.id,
        operations: [restore, fields("restored")],
        context,
      } as never);
      expect(result).toMatchObject({
        operationResults: [{ applied: true }, { applied: true }],
        userErrors: [],
      });
      expect(await repo.file.findAnyById(file.id)).toMatchObject({
        deletedAt: null,
        altText: "restored",
      });
      expect((await state(file.id)).deletionState).toBe("ACTIVE");
    });

    it("SC-fu4h a database failure rolls back its position and keeps the completed one", async () => {
      const { context, group } = await library();
      const file = await stored(group);
      const source = await stored(group);
      const id = randomUUID();
      const input = {
        fileId: file.id,
        operations: [
          fields("applied"),
          {
            type: "sourceCreate",
            sourceFileId: source.id,
            values: { kind: "video", format: "mp4" },
            meta: { fieldPrefix: ["operations", "sources", "0"] },
          },
        ],
        context,
      };
      const accept = await refuse("media_sources", "INSERT");
      try {
        await expect(command("media.fileUpdate", id, input)).rejects.toThrow();
      } finally {
        await accept();
      }
      expect((await repo.file.findAnyById(file.id))!.altText).toBe("applied");
      expect(await count("media_sources")).toBe(0);
      expect(attempts).toEqual([]);

      engine.forget();
      await db.pool.query("UPDATE media.files SET alt_text='later' WHERE id=$1", [file.id]);
      expect(await command("media.fileUpdate", id, input)).toMatchObject({
        operationResults: [{ applied: true }, { applied: true }],
        userErrors: [],
      });
      expect((await repo.file.findAnyById(file.id))!.altText).toBe("later");
      expect(await count("media_sources")).toBe(1);
    });

    it("SC-fu7t clearing a fatal error makes the file collectable again", async () => {
      const { context, group } = await library();
      const file = await stored(group);
      await trash(file.id, 31);
      await db.pool.query(
        "UPDATE media.file_deletion_states SET deletion_error_code='FATAL',last_deletion_error='denied',failed_at=now() WHERE file_id=$1",
        [file.id],
      );
      const { deletedAt } = (await repo.file.findAnyById(file.id))!;
      expect(await collect()).toMatchObject({ attempted: 0 });
      await command("media.fileUpdate", randomUUID(), {
        fileId: file.id,
        operations: [clearError],
        context,
      } as never);
      expect(await state(file.id)).toMatchObject({
        deletionState: "SOFT_DELETED",
        deletionErrorCode: null,
        lastDeletionError: null,
        failedAt: null,
      });
      expect((await repo.file.findAnyById(file.id))!.deletedAt).toBe(deletedAt);
      expect(await collect()).toMatchObject({ deleted: 1 });
    });

    it("SC-fu7u clearing a missing error is rejected without a change", async () => {
      const { context, group } = await library();
      const file = await stored(group);
      await trash(file.id);
      const before = await state(file.id);
      expect(
        await command("media.fileUpdate", randomUUID(), {
          fileId: file.id,
          operations: [clearError],
          context,
        } as never),
      ).toMatchObject({
        operationResults: [{ applied: false, errors: [{ code: "INVALID_STATE" }] }],
        userErrors: [{ code: "INVALID_STATE" }],
      });
      expect(await state(file.id)).toEqual(before);
      expect(attempts).toEqual([]);
    });

    it("SC-fu7v clearing a collector error skips the cooldown", async () => {
      const { context, group } = await library();
      const cleared = await stored(group);
      const waiting = await stored(group);
      await trash(cleared.id, 31);
      await trash(waiting.id, 31);
      owners.clear();
      expect(await collect()).toMatchObject({ skipped: 2, deleted: 0 });
      expect((await state(cleared.id)).deletionErrorCode).toBe("RETRYABLE");
      owners.set(context.projectId, context.organizationId);
      await command("media.fileUpdate", randomUUID(), {
        fileId: cleared.id,
        operations: [clearError],
        context,
      } as never);
      expect(await state(cleared.id)).toMatchObject({ deletionErrorCode: null, failedAt: null });
      expect(await collect()).toMatchObject({ attempted: 1, deleted: 1 });
      expect(removed).toEqual([cleared.id]);
    });

    it("SC-fu9g a refused publication is repeated from the stored changes", async () => {
      const { context, group } = await library();
      const file = await stored(group);
      await trash(file.id);
      const id = randomUUID();
      const input = { fileId: file.id, operations: [restore, fields("first")], context };
      refusals = 1;
      await expect(command("media.fileUpdate", id, input)).rejects.toThrow();
      expect(events.size).toBe(0);
      expect((await repo.file.findAnyById(file.id))!.altText).toBe("first");

      engine.forget();
      await db.pool.query("UPDATE media.files SET alt_text='later' WHERE id=$1", [file.id]);
      expect(await command("media.fileUpdate", id, input)).toMatchObject({ userErrors: [] });
      expect((await repo.file.findAnyById(file.id))!.altText).toBe("later");
      expect(accepted("fileUpdated")).toHaveLength(1);
      expect(attempts).toHaveLength(2);
      expect(attempts[1]).toEqual(attempts[0]);
      expect(attempts[1]!.event.audit).toMatchObject({
        operations: [{ type: "lifecycle" }, { type: "fields" }],
      });
    });

    it("SC-fd5w deletions of different files use different queue partitions", async () => {
      const { context } = await library();
      const partitions: string[] = [];
      const runWorkflow = async (
        _name: string,
        _input: unknown,
        _identity: unknown,
        options: { enqueueOptions: { queuePartitionKey: string } },
      ) => {
        partitions.push(options.enqueueOptions.queuePartitionKey);
        return { deletedFileId: null, userErrors: [] };
      };
      const { mediaMutation } = await resolvers(context, {
        kernel: { getServices: () => ({ broker: { runWorkflow } }) },
      });
      const resolver = await mediaMutation({});
      const [first, second] = [randomUUID(), randomUUID()].map((id) =>
        encodeGlobalIdByType(id, GlobalIdEntity.File),
      );
      for (const fileId of [first!, second!, first!]) {
        await resolver.fileDelete({ fileId } as never);
      }
      expect(partitions[0]).not.toBe(partitions[1]);
      expect(partitions[2]).toBe(partitions[0]);
    });
  });

  describe("external files and storage settings", () => {
    const external = (context: Context, params: object = {}) =>
      ({
        params: {
          provider: "URL",
          externalId: "https://example.test/a.pdf",
          url: "https://example.test/a.pdf",
          ...params,
        },
        context,
      }) as { context: Context; params: never };
    interface Created {
      file: { id: string } | null;
      userErrors: object[];
    }
    const register = (input: { context: Context }, id: string = randomUUID()) =>
      command<Created>("media.fileCreateExternal", id, input);

    it("SC-fx3q a refused metadata write leaves no file and no event", async () => {
      const { context } = await library();
      const accept = await refuse("external_media", "INSERT");
      try {
        await expect(register(external(context))).rejects.toThrow();
      } finally {
        await accept();
      }
      for (const table of ["files", "external_media", "file_deletion_states"]) {
        expect(await count(table)).toBe(0);
      }
      expect(attempts).toEqual([]);
      expect((await register(external(context))).file).not.toBeNull();
    });

    it("SC-fx4f a repeated idempotency key returns the original file unchanged", async () => {
      const { context } = await library();
      const { file } = await register(
        external(context, { idempotencyKey: "import-1", originalName: "a.pdf" }),
      );
      const before = await repo.file.findAnyById(file!.id);
      const repeated = await register(
        external(context, {
          idempotencyKey: "import-1",
          externalId: "https://example.test/b.pdf",
          url: "https://example.test/b.pdf",
          originalName: "b.pdf",
        }),
      );
      expect(repeated).toEqual({ file, userErrors: [] });
      expect(await repo.file.findAnyById(file!.id)).toEqual(before);
      expect(await count("files")).toBe(1);
      expect(attempts).toHaveLength(1);
    });

    it("SC-fx4i one idempotency key belongs to each project separately", async () => {
      const first = await library();
      const second = await library();
      const results = [];
      for (const { context } of [first, second]) {
        results.push(await register(external(context, { idempotencyKey: "import-1" })));
      }
      const [a, b] = results.map((result) => result.file!.id);
      expect(a).not.toBe(b);
      expect((await repo.file.findAnyById(a!))!.assetGroupId).toBe(first.group.id);
      expect((await repo.file.findAnyById(b!))!.assetGroupId).toBe(second.group.id);
      expect(accepted("fileCreated").map((event) => event.context.organizationId)).toEqual([
        first.context.organizationId,
        second.context.organizationId,
      ]);
    });

    it("SC-fe47 a project group is not reused with another or a missing organization", async () => {
      const { context, group } = await library();
      const { file } = await register(external(context));
      const before = await repo.file.findAnyById(file!.id);
      await expect(
        register(external({ ...context, organizationId: randomUUID() })),
      ).rejects.toThrow("MEDIA_OWNER_MISMATCH");
      const { FileCreateExternalScript } =
        await import("../workflows/file-create-external/scripts/index.js");
      await expect(
        kernel.runScript(FileCreateExternalScript, external(context).params, {
          projectId: context.projectId,
          userId: context.userId,
        } as never),
      ).rejects.toThrow("MEDIA_OWNER");
      expect(await repo.assetGroup.findById(group.id)).toEqual(
        expect.objectContaining({ organizationId: context.organizationId }),
      );
      expect(await repo.file.findAnyById(file!.id)).toEqual(before);
      expect(await count("files")).toBe(1);
    });

    it("SC-bk5w a refused publication does not create a second bucket", async () => {
      const { context } = await library();
      const id = randomUUID();
      const input = { params: { bucketName: "project-files" }, context };
      refusals = 1;
      await expect(command("media.bucketCreate", id, input)).rejects.toThrow();
      expect(await count("buckets")).toBe(1);
      const result = await command("media.bucketCreate", id, input);
      const bucket = (await repo.bucket.findByBucketName("project-files"))!;
      expect(result).toEqual({ bucket: { id: bucket.id }, userErrors: [] });
      expect(await count("buckets")).toBe(1);
      expect(attempts).toHaveLength(2);
      expect(attempts[1]).toEqual(attempts[0]);
      expect(accepted("bucketCreated")).toMatchObject([{ payload: { bucketId: bucket.id } }]);
    });

    const cdn = { name: "main", provider: "custom", baseUrl: "https://cdn.example.test" };
    it("SC-cc6s SC-cd5u publishes one audited event for a creation and for a deletion", async () => {
      const { context, group } = await library();
      const created = await command<{ configuration: { id: string } }>(
        "media.cdnConfigurationCreate",
        randomUUID(),
        { params: cdn, context } as never,
      );
      const { id } = created.configuration;
      expect(created).toEqual({ configuration: { id }, userErrors: [] });
      expect(await repo.cdnConfiguration.findById(group.id, id)).toMatchObject(cdn);
      await repo.cdnRoutingRule.create(group.id, { cdnConfigurationId: id, name: "all" });
      const deleted = await command("media.cdnConfigurationDelete", randomUUID(), {
        cdnConfigurationId: id,
        context,
      } as never);
      expect(deleted).toEqual({ deletedConfigurationId: id, userErrors: [] });
      expect(await repo.cdnConfiguration.findById(group.id, id)).toBeNull();
      expect(await repo.cdnRoutingRule.getAll(group.id)).toEqual([]);
      expect(attempts).toHaveLength(2);
      for (const [type, action] of [
        ["cdnConfigurationCreated", "CREATE"],
        ["cdnConfigurationDeleted", "DELETE"],
      ] as const) {
        expect(accepted(type)).toMatchObject([
          {
            payload: { cdnConfigurationId: id, projectId: context.projectId },
            context: { organizationId: context.organizationId },
            actor: { type: "user", id: context.userId },
            audit: { projectId: context.projectId, action },
          },
        ]);
      }
    });

    it("SC-cc6t a refused publication does not create a second configuration", async () => {
      const { context, group } = await library();
      const id = randomUUID();
      const input = { params: cdn, context };
      refusals = 1;
      await expect(command("media.cdnConfigurationCreate", id, input)).rejects.toThrow();
      const [configuration] = await repo.cdnConfiguration.getAll(group.id);
      expect(await command("media.cdnConfigurationCreate", id, input)).toEqual({
        configuration: { id: configuration!.id },
        userErrors: [],
      });
      expect(await repo.cdnConfiguration.getAll(group.id)).toEqual([configuration]);
      expect(attempts).toHaveLength(2);
      expect(attempts[1]).toEqual(attempts[0]);
    });

    it("SC-cc3r a configuration of a missing adapter is stored and falls back to the origin", async () => {
      const { context, group } = await library();
      const file = await stored(group);
      const { configuration } = await command<{ configuration: { id: string } | null }>(
        "media.cdnConfigurationCreate",
        randomUUID(),
        {
          params: { ...cdn, isDefault: true, transformStrategy: "future-adapter" },
          context,
        } as never,
      );
      expect(configuration).not.toBeNull();
      const configurations = await repo.cdnConfiguration.getAll(group.id);
      const { CdnDeliveryService } = await import("../infrastructure/cdn/index.js");
      const delivery = await new CdnDeliveryService().resolve(
        file,
        { rules: [], configurations, objectPath: file.id },
        { transform: { maxWidth: 100 } },
      );
      expect(delivery).toMatchObject({
        url: file.url,
        fallback: true,
        userErrors: [{ code: "TRANSFORM_ADAPTER_UNAVAILABLE" }],
      });
    });
  });

  describe("uploads and reads", () => {
    it("SC-fa8p an App works with its private document only in its own namespace", async () => {
      const app = await application();
      const { fileId } = await app.upload({});
      expect(
        await repo.file.getConnection({
          ownerId: app.context.projectId,
          organizationId: app.context.organizationId,
          first: 10,
        } as never),
      ).toMatchObject({ edges: [], totalCount: 0 });
      const { file } = await resolvers(app.context);
      await expect(file(fileId!).then((resolver) => resolver.$data)).rejects.toThrow(
        "File not found",
      );
      expect(await app.read(fileId!)).toEqual({
        contentBase64: Buffer.from("report").toString("base64"),
      });
      expect((await app.url(fileId!)).url).toMatch(/ttl=300$/);

      await expect(app.upload({ role: "other.report", idempotencyKey: "other" })).rejects.toThrow(
        "MEDIA_APP_ROLE_FORBIDDEN",
      );
      const chunk = Buffer.alloc(6 * 1024 * 1024).toString("base64");
      // 18 MiB is above the standard limit of 16 MiB.
      const large = {
        contentBase64: undefined,
        contentChunksBase64: [chunk, chunk, chunk],
        idempotencyKey: "large",
      };
      expect(await app.upload(large)).toMatchObject({
        fileId: null,
        userErrors: [{ code: "INVALID_FILE_SIZE" }],
      });
      app.scopes.push("media.largeGeneratedFiles");
      expect(await app.upload(large)).toMatchObject({
        fileId: expect.any(String),
        userErrors: [],
      });
    });

    it("SC-u4p9 unsupported content creates neither a file nor an object", async () => {
      const { context } = await library();
      await allowUploads(context.organizationId);
      const { FileUploadScript } = await import("../scripts/file/FileUploadScript.js");
      const file = Promise.resolve({
        filename: "photo.png",
        mimetype: "image/png",
        createReadStream: () => Readable.from([Buffer.from("#!/bin/sh\necho not an image\n")]),
      });
      const result = await kernel.runScript(
        FileUploadScript,
        { file: file as never },
        { ...context, requestId: "request" },
      );
      expect(result).toMatchObject({
        file: null,
        userErrors: [{ code: "UNSUPPORTED_FILE_TYPE", field: ["file"] }],
      });
      for (const table of ["files", "file_deletion_states", "s3_objects", "upload_attempt"]) {
        expect(await count(table)).toBe(0);
      }
      expect(objects.size).toBe(0);
    });

    it("SC-u4qc a failed registration reports its error and leaves the object to the collector", async () => {
      const { context } = await library();
      await allowUploads(context.organizationId);
      const upload = await managedUpload();
      const create = jest
        .spyOn(repo.s3Object, "create")
        .mockRejectedValueOnce(new Error("Object row was not stored"));
      try {
        await expect(
          upload.upload(projectOwner(context), Buffer.from("report"), report),
        ).rejects.toThrow("Object row was not stored");
      } finally {
        create.mockRestore();
      }
      for (const table of ["files", "file_deletion_states", "s3_objects"]) {
        expect(await count(table)).toBe(0);
      }
      const { rows } = await db.pool.query(
        "SELECT object_key, abandoned FROM media.upload_attempt",
      );
      expect(rows).toEqual([{ object_key: [...objects.keys()][0], abandoned: true }]);
      // The next run does not wait for the reservation to expire.
      await collect();
      expect(objects.size).toBe(0);
      expect(await count("upload_attempt")).toBe(0);
    });

    it("SC-mau1 an unregistered object is removed without touching a later upload", async () => {
      const { context } = await library();
      await allowUploads(context.organizationId);
      const upload = await managedUpload();
      const owner = projectOwner(context);
      // The process exits after the storage accepted the object.
      const lost = await upload.store(owner, Buffer.from("report"), report);
      const later = await upload.upload(owner, Buffer.from("report"), report);
      const kept = (await repo.s3Object.findByFileId(later.id))!.objectKey;
      await collect();
      expect([...objects.keys()].sort()).toEqual([lost.objectKey, kept].sort());

      await db.pool.query(
        "UPDATE media.upload_attempt SET expires_at=now()-interval '1 minute' WHERE id=$1",
        [lost.attemptId],
      );
      await collect();
      expect(removed).toEqual([lost.objectKey]);
      expect([...objects.keys()]).toEqual([kept]);
      expect(await count("upload_attempt")).toBe(0);
      expect((await state(later.id)).deletionState).toBe("ACTIVE");
    });

    it("SC-mau2 closing a project waits for the object being written", async () => {
      const { context, group } = await library();
      await allowUploads(context.organizationId);
      const close = () =>
        actions.removeProjectAssetGroup(
          {
            projectId: context.projectId,
            organizationId: context.organizationId,
            userId: context.userId,
          } as never,
          { caller: { kind: "action", service: "iam" } } as never,
        );
      const closing: unknown[] = [];
      beforeWrite = async () => {
        closing.push(await close());
      };
      const upload = await managedUpload();
      await expect(
        upload.upload(projectOwner(context), Buffer.from("report"), report),
      ).rejects.toThrow("MEDIA_OWNER_CLOSED");
      expect(closing).toMatchObject([
        { deletedAssetGroupId: null, userErrors: [{ code: "MEDIA_CLOSING" }] },
      ]);
      expect(await count("files")).toBe(0);
      expect(objects.size).toBe(1);
      expect(await repo.assetGroup.findById(group.id)).not.toBeNull();

      expect(await close()).toMatchObject({ deletedAssetGroupId: group.id, userErrors: [] });
      expect(objects.size).toBe(0);
      expect(await count("upload_attempt")).toBe(0);
    });

    it("SC-uij2 a job reports a created, a missing and a reused image in their order", async () => {
      const { context, group } = await library();
      await allowUploads(context.organizationId);
      const image = Buffer.from(JPEG, "base64");
      const requests: string[] = [];
      const server = createServer((request, response) => {
        requests.push(request.url!);
        if (request.url === "/photo.jpg") {
          response.writeHead(200, { "content-type": "image/jpeg" }).end(image);
        } else {
          response.writeHead(404).end();
        }
      });
      await new Promise<void>((resolve) => {
        server.listen(0, "127.0.0.1", resolve);
      });
      const previous = process.env.MEDIA_REMOTE_IMAGE_ALLOWED_PRIVATE_HOSTS;
      process.env.MEDIA_REMOTE_IMAGE_ALLOWED_PRIVATE_HOSTS = "127.0.0.1";
      try {
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        const existing = await stored(group, { sourceUrl: `${base}/known.jpg` });
        const { jobId } = await command<{ jobId: string }>(
          "media.fileUploadFromUrl",
          randomUUID(),
          {
            requestKey: "import",
            urls: [`${base}/photo.jpg`, `${base}/missing.jpg`, `${base}/known.jpg`],
            context,
          } as never,
        );
        const job = (await repo.urlUploadJob.read(context, jobId))!;
        expect(job.status).toBe("COMPLETED");
        expect(job.items).toMatchObject([
          { position: 0, status: "SUCCEEDED", error_code: null },
          { position: 1, status: "FAILED", file_id: null, error_code: "REMOTE_IMAGE_HTTP_STATUS" },
          { position: 2, status: "SUCCEEDED", file_id: existing.id, error_code: null },
        ]);
        const created = (await repo.s3Object.findByFileId(job.items[0]!.file_id!))!;
        expect(objects.get(created.objectKey)).toEqual(image);
        expect(await count("files")).toBe(2);
        expect(requests).toEqual(["/photo.jpg", "/missing.jpg"]);
      } finally {
        if (previous === undefined) {
          delete process.env.MEDIA_REMOTE_IMAGE_ALLOWED_PRIVATE_HOSTS;
        } else {
          process.env.MEDIA_REMOTE_IMAGE_ALLOWED_PRIVATE_HOSTS = previous;
        }
        await new Promise((resolve) => {
          server.close(resolve);
        });
      }
    });

    it("SC-fl47 a project file is not found without a verified organization", async () => {
      const { context, group } = await library();
      const file = await stored(group);
      const { projectId, organizationId } = context;
      expect(await repo.file.findAccessibleById(file.id, { projectId, organizationId })).toEqual(
        expect.objectContaining({ id: file.id }),
      );
      for (const missing of [undefined, null]) {
        const scope = { projectId, organizationId: missing };
        expect(await repo.file.findAccessibleById(file.id, scope)).toBeNull();
        expect(await repo.file.findAccessibleByIds([file.id], scope)).toEqual([]);
        expect(await new Loader(repo, scope).file.load(file.id)).toBeNull();
      }
    });

    it("SC-a9r5 a source of another library fails its field and is not looked up", async () => {
      const { context, group } = await library();
      const file = await stored(group);
      const foreign = await stored((await library()).group);
      await repo.mediaSource.create({
        mediaFileId: file.id,
        sourceFileId: foreign.id,
        kind: "IMAGE",
        format: "RAW",
      });
      const registry = await resolvers(context);
      const [source] = await (await registry.file(file.id)).sources();
      const lookup = jest.spyOn(repo.file, "findAccessibleByIds");
      try {
        const read = async () => (await source!).sourceFile();
        await expect(read()).rejects.toMatchObject({
          extensions: { code: "MEDIA_SOURCE_INTEGRITY" },
        });
        expect(lookup).not.toHaveBeenCalled();
      } finally {
        lookup.mockRestore();
      }
    });

    it("SC-q8m2 a file deleted while it is being read reports an inconsistency", async () => {
      const { context, group } = await library();
      const file = await stored(group);
      await stored(group);
      const before = await (await resolvers(context)).file(file.id);
      await before.$data;
      expect(await before.deletionState()).toBe("ACTIVE");

      const resolver = await (await resolvers(context)).file(file.id);
      expect(await resolver.$data).toMatchObject({ id: file.id });
      await trash(file.id);
      expect(await (await hardDelete(file.id)).run()).toEqual({ deleted: true });
      await expect(resolver.deletionState()).rejects.toThrow("MEDIA_MISSING_LIFECYCLE");
    });

    it("SC-p3k8 pages keep the order of missing names and of sizes above the safe integer", async () => {
      const { context, group } = await library();
      const rows = [
        [null, "9007199254740992"],
        ["c", "9007199254740993"],
        [null, "9007199254740994"],
        ["a", "10"],
        ["b", "9"],
      ] as const;
      const names = new Map<string, string | null>();
      const sizes = new Map<string, string>();
      for (const [name, size] of rows) {
        const { id } = await stored(group);
        await db.pool.query("UPDATE media.files SET original_name=$2,size_bytes=$3 WHERE id=$1", [
          id,
          name,
          size,
        ]);
        names.set(id, name);
        sizes.set(id, size);
      }
      const walk = async (field: string, direction: string) => {
        const seen: string[] = [];
        let after: string | undefined;
        for (let page = 0; page < 10; page++) {
          const { edges, pageInfo } = await repo.file.getConnection({
            ownerId: context.projectId,
            organizationId: context.organizationId,
            first: 1,
            after,
            orderBy: [{ field, direction }],
          } as never);
          seen.push(...edges.map((edge) => edge.nodeId));
          if (!pageInfo.hasNextPage) {
            break;
          }
          after = edges[0]!.cursor;
        }
        return seen;
      };
      const named = async (direction: string) =>
        (await walk("originalName", direction)).map((id) => names.get(id));
      const sized = async (direction: string) =>
        (await walk("sizeBytes", direction)).map((id) => sizes.get(id));
      expect(await named("asc")).toEqual(["a", "b", "c", null, null]);
      expect(await named("desc")).toEqual([null, null, "c", "b", "a"]);
      const ascending = ["9", "10", "9007199254740992", "9007199254740993", "9007199254740994"];
      expect(await sized("asc")).toEqual(ascending);
      expect(await sized("desc")).toEqual([...ascending].reverse());
    });
  });
});
