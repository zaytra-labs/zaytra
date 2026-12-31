import { fromEpochMicroseconds, epochMicroseconds } from "@zaytra/drizzle-query";
import { jest, afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { randomUUID } from "node:crypto";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { TransactionManager } from "@zaytra/service-runtime";
import {
  contend,
  isolatedPostgres,
  postgresTestUrl,
} from "../../../../scripts/testing/postgres.js";
import * as schema from "../repositories/models/index.js";
import { CommandResults } from "@zaytra/service-runtime";
import { AssetGroupRepository } from "../repositories/AssetGroupRepository.js";
import { installMediaPolicy, storageUsage } from "../repositories/StorageCapacity.js";
import { Repository } from "../repositories/Repository.js";
import { Loader } from "../loaders/Loader.js";
import { FileBackRefRepository } from "../repositories/FileBackRefRepository.js";
import { FileRepository } from "../repositories/FileRepository.js";
import { FileDeletionStateRepository } from "../repositories/FileDeletionStateRepository.js";

import { moveToTrash } from "../lifecycle/FileLifecycle.js";
import { ProfileCollection } from "../lifecycle/ProfileCollection.js";
import { CollectionRepository } from "../repositories/CollectionRepository.js";
jest.unstable_mockModule("../infrastructure/s3/index.js", () => ({
  buildPublicUrl: () => "",
  getBucketName: () => "test",
}));

const integration = postgresTestUrl ? describe : describe.skip;
integration("Media PostgreSQL 18", () => {
  let db: Awaited<ReturnType<typeof isolatedPostgres>>;
  beforeAll(async () => {
    db = await isolatedPostgres("media");
  }, 30000);
  afterAll(async () => {
    await db?.close();
  });
  function fixture() {
    const connection: NodePgDatabase<typeof schema> = drizzle(db.pool, { schema });
    const tx = TransactionManager.forService("media", connection);
    return {
      tx,
      groups: new AssetGroupRepository(connection, tx),
      refs: new FileBackRefRepository(connection, tx),
      files: new FileRepository(connection, tx),
      states: new FileDeletionStateRepository(connection, tx),
      receipts: new CommandResults("media", tx),
    };
  }

  it("SC-av7r releases only the specified avatar attachment, including on retry", async () => {
    const { tx, groups, files, refs } = fixture();
    const ownerId = randomUUID();
    const group = await tx.run(() => groups.provision("user_profile", ownerId, randomUUID()));
    const file = await files.create(group!.id, {
      provider: "URL",
      url: "https://example.test/avatar",
    });
    const key = {
      ownerType: "user_profile",
      ownerId,
      service: "iam",
      entityType: "user",
      entityId: ownerId,
      fileId: file.id,
      role: "avatar",
    } as const;
    const first = { ...key, attachmentId: randomUUID() };
    const second = { ...key, attachmentId: randomUUID() };
    expect((await refs.link(first)).inserted).toBe(true);
    expect((await refs.link(first)).inserted).toBe(false);
    expect((await refs.link(second)).inserted).toBe(true);
    await refs.unlink(first);
    await refs.unlink(first);
    await refs.unlink(key);
    expect(await refs.hasLink(first)).toBe(false);
    expect(await refs.hasLink(second)).toBe(true);
    expect(await refs.countByFileId(file.id)).toBe(1);
    await refs.unlink(second);
    expect(await refs.countByFileId(file.id)).toBe(0);
  });

  it.each([false, true])(
    "owner close serializes with provisioning, rollback=%s",
    async (rollback) => {
      const { tx, groups } = fixture();
      const id = randomUUID(),
        organizationId = randomUUID();
      await contend(
        db.pool,
        tx,
        () => groups.provision("project", id, id, organizationId),
        () => groups.closeProvision("project", id, id),
        rollback,
      );
      const closed = await groups.findByOwner("project", id);
      if (closed) {
        expect(closed.closing).toBe(true);
        expect(await groups.finishClosure(closed.id)).toBe(true);
      }
      expect(await groups.findByOwner("project", id)).toBeNull();
      await expect(
        tx.run(() => groups.provision("project", id, id, organizationId)),
      ).rejects.toThrow("MEDIA_PROVISION_CONFLICT");
    },
    15000,
  );

  it.each([false, true])(
    "SC-fu7s SC-fu7q SC-fug9 a restore cannot steal an active GC claim, rollback=%s",
    async (rollback) => {
      const { tx, groups, files, states } = fixture();
      const group = await tx.run(() =>
        groups.provision("project", randomUUID(), randomUUID(), randomUUID()),
      );
      const file = await files.create(group!.id, {
        provider: "URL",
        url: "https://example.test/a",
      });
      await tx.run(async () => {
        await states.create(file.id);
        await states.softDeleteIfEligible(file.id);
        await files.softDelete(file.id, "1970-01-01T00:00:00.000000Z");
      });
      const generation = (await states.findByFileId(file.id))!.generation;
      let token: import("../types/deletion.js").DeleteAttempt | undefined;
      const restored = await contend(
        db.pool,
        tx,
        async () => {
          token = (await states.claim(file.id, generation, "test-workflow"))!;
        },
        async () => {
          const result = await states.restore(file.id);
          if (result.success) {
            await files.restore(file.id);
          }
          return result;
        },
        rollback,
      );
      expect(restored).toEqual(
        rollback ? { success: true } : { success: false, error: "FILE_BEING_DELETED" },
      );
      expect(!!(await states.authorizeStorage(token!))).toBe(!rollback);
      expect((await states.findByFileId(file.id))?.deletionState).toBe(
        rollback ? "ACTIVE" : "DELETING",
      );
    },
    15000,
  );

  it("SC-hd6u SC-hd7s rejects stale storage, rollback and finalization and keeps the receipt after closure", async () => {
    const { tx, groups, files, states } = fixture();
    const organizationId = randomUUID();
    const group = (await tx.run(() =>
      groups.provision("project", randomUUID(), randomUUID(), organizationId),
    ))!;
    const file = await files.create(group.id, {
      provider: "URL",
      url: "https://example.test/receipt",
    });
    const state = await states.create(file.id);
    await files.softDelete(file.id);
    await states.softDeleteIfEligible(file.id);
    const old = (await states.claim(file.id, state.generation, "old"))!;
    await db.pool.query(
      "UPDATE media.file_deletion_states SET deleting_started_at='2020-01-01 01:02:03.123456+00',storage_pending=true WHERE file_id=$1",
      [file.id],
    );
    old.startedAt = "2020-01-01T01:02:03.123456Z";
    expect(
      await states.claim(file.id, state.generation, "too-early", {
        ...old,
        startedAt: "2020-01-01T01:02:03.123457Z",
      }),
    ).toBeNull();
    const current = (await states.claim(file.id, state.generation, "new", old))!;
    expect(await states.failClaim(old, "stale", "RETRYABLE", randomUUID())).toBe(false);
    expect(await states.authorizeStorage(old)).toBeNull();
    expect(await tx.run(() => states.finalize(old, organizationId))).toBeNull();
    expect(await states.restore(file.id)).toEqual({ success: false, error: "FILE_BEING_DELETED" });
    expect(await states.findByFileId(file.id)).toMatchObject({
      deletionState: "DELETING",
      attemptId: current.attemptId,
      storagePending: true,
      lastDeletionError: null,
    });
    const receipt = await tx.run(async () => {
      await files.lockById(file.id);
      return states.finalize(current, organizationId);
    });
    expect(receipt?.accepted).toBe(false);
    expect(receipt?.applicationSequence).toMatch(/^[1-9][0-9]*$/);
    expect(receipt?.appliedAt).toMatch(/\.\d{6}Z$/);
    expect(await states.receipt(file.id, state.generation, organizationId)).toEqual(receipt);
    expect(await files.findAnyById(file.id)).toBeNull();
    await tx.run(() => groups.closeProvision("project", group.ownerId));
    expect(await groups.finishClosure(group.id)).toBe(false);
    await states.acknowledge(receipt!);
    expect(await groups.finishClosure(group.id)).toBe(true);
    expect((await states.receipt(file.id, state.generation, organizationId))?.accepted).toBe(true);
    expect(await states.receipt(file.id, state.generation, randomUUID())).toBeNull();
  });

  it("SC-md17 fences every field and invalidates a late rejection after re-entry", async () => {
    const repo = await media();
    const group = (await repo.txManager.run(() =>
      repo.assetGroup.provision("project", randomUUID(), randomUUID(), randomUUID()),
    ))!;
    const file = await repo.file.create(group.id, {
      provider: "S3",
      url: "https://example.test/owned",
    });
    const states = repo.fileDeletionState;
    const { generation } = await states.create(file.id);
    await repo.txManager.run(() => moveToTrash(repo, file.id, true));
    const owner = (await states.claim(file.id, generation, "current"))!;
    expect(owner.startedAt).toMatch(/\.\d{6}Z$/);
    for (const patch of [
      { fileId: randomUUID() },
      { generation: randomUUID() },
      { workflowId: "other" },
      { attemptId: randomUUID() },
      { startedAt: fromEpochMicroseconds(epochMicroseconds(owner.startedAt) + 1n) },
    ]) {
      const stale = { ...owner, ...patch };
      expect(await states.authorizeStorage(stale)).toBeNull();
      expect(await states.failClaim(stale, "obsolete")).toBe(false);
      expect(
        await repo.txManager.run(() => states.finalize(stale, group.organizationId!)),
      ).toBeNull();
    }
    const first = (await states.authorizeStorage(owner))!;
    expect(first.requestId).toEqual(expect.any(String));
    expect((await states.authorizeStorage(owner))?.requestId).toBeNull();
    expect(await states.retryRejected(owner, first.requestId!)).toBe(false);
    expect(await states.failClaim(owner, "late", "FATAL", first.requestId!)).toBe(false);
    expect(await states.restore(file.id)).toMatchObject({ success: false });
    expect(await states.resetStale(owner, "9999-12-01T00:00:00.000000Z")).toBe(false);
  });

  it("defers unresolved project files only for the selected generation", async () => {
    const repo = await media();
    const projectId = randomUUID(),
      organizationId = randomUUID();
    const group = await repo.txManager.run(() =>
      repo.assetGroup.provision("project", projectId, randomUUID(), organizationId),
    );
    const file = await repo.file.create(group!.id, {
      provider: "URL",
      url: "https://example.test/deferred",
    });
    const { generation } = await repo.fileDeletionState.create(file.id);
    await repo.file.softDelete(file.id);
    await repo.fileDeletionState.softDeleteIfEligible(file.id);
    const collection = new CollectionRepository(repo);
    const targets = await collection.batch(
      "trash",
      new Date(Date.now() + 31 * 86400000).toISOString(),
      null,
    );
    const target = targets.find((t) => t.fileId === file.id)!;
    expect(target).toMatchObject({ projectId, organizationId, generation });
    await collection.deferUnresolved([{ ...target, generation: randomUUID() }]);
    expect((await repo.fileDeletionState.findByFileId(file.id))?.deletionErrorCode).toBeNull();
    await collection.deferUnresolved([target]);
    expect((await repo.fileDeletionState.findByFileId(file.id))?.deletionErrorCode).toBe(
      "RETRYABLE",
    );
  });

  it("restoring rotates the generation and preserves the user's poster", async () => {
    const { tx, groups, files, states } = fixture();
    const group = (await tx.run(() =>
      groups.provision("project", randomUUID(), randomUUID(), randomUUID()),
    ))!;
    const poster = await files.create(group.id, {
      provider: "URL",
      url: "https://example.test/poster",
      mediaType: "IMAGE",
    });
    const video = await files.create(group.id, {
      provider: "URL",
      url: "https://example.test/video",
      previewFileId: poster.id,
    });
    const { generation } = await states.create(video.id);
    await states.create(poster.id);
    expect(await files.createsCycle(poster.id, video.id, group.id)).toBe(true);
    await files.softDelete(video.id);
    await states.softDeleteIfEligible(video.id);
    await states.restore(video.id);
    await files.restore(video.id);
    await files.softDelete(video.id);
    await states.softDeleteIfEligible(video.id);
    expect(await states.claim(video.id, generation, "late")).toBeNull();
    const current = (await states.findByFileId(video.id))!;
    const token = await states.claim(video.id, current.generation, "new");
    await tx.run(async () => {
      await files.lockById(video.id);
      await states.finalize(token!, group.organizationId!);
    });
    expect(await files.findById(poster.id)).toMatchObject({ id: poster.id });
  });

  it("keeps a closing owner until committed files and interrupted reservations are gone", async () => {
    const { tx, groups, files, states } = fixture();
    const owner = randomUUID(),
      organization = randomUUID();
    const group = (await tx.run(() =>
      groups.provision("project", owner, randomUUID(), organization),
    ))!;
    const bucketId = randomUUID(),
      attemptId = randomUUID();
    await db.pool.query("INSERT INTO media.buckets(id,bucket_name) VALUES($1,$2)", [
      bucketId,
      bucketId,
    ]);
    await db.pool.query(
      `INSERT INTO media.upload_attempt(id,asset_group_id,bucket_id,object_key,content_hash,reserved_bytes,expires_at)
      VALUES($1,$2,$3,'interrupted','hash',100,now()+interval '1 hour')`,
      [attemptId, group.id, bucketId],
    );
    const file = await files.create(group.id, {
      provider: "S3",
      origin: "GENERATED",
      access: "PRIVATE",
      url: null,
      privateOwner: "app",
    });
    await states.create(file.id);
    expect(await files.findLibraryFile(file.id, owner, organization, true)).toBeNull();
    expect(await tx.run(() => groups.closeProvision("project", owner))).toBe(group.id);
    await expect(
      groups.getOrCreate({ ownerType: "project", ownerId: owner, organizationId: organization }),
    ).rejects.toThrow("MEDIA_OWNER_CLOSED");
    expect(await groups.finishClosure(group.id)).toBe(false);
    expect(await files.findAnyById(file.id)).toBeTruthy();
    expect(
      (await db.pool.query("SELECT object_key FROM media.upload_attempt WHERE id=$1", [attemptId]))
        .rows,
    ).toEqual([{ object_key: "interrupted" }]);
  });

  it.each([1, 10, 50, 100])(
    "bounds list and delivery reads for a page of %i files",
    async (size) => {
      const projectId = randomUUID(),
        organizationId = randomUUID(),
        groupId = randomUUID();
      await db.pool.query(
        "INSERT INTO media.asset_groups(id,owner_type,owner_id,organization_id) VALUES ($1,'project',$2,$3)",
        [groupId, projectId, organizationId],
      );
      await db.pool.query(
        `WITH created AS (INSERT INTO media.files(id,asset_group_id,provider,url)
      SELECT gen_random_uuid(),$1,'S3','https://example.test/o' FROM generate_series(1,$2::int) RETURNING id)
      INSERT INTO media.file_deletion_states(file_id) SELECT id FROM created`,
        [groupId, size],
      );
      const bucketId = randomUUID();
      await db.pool.query("INSERT INTO media.buckets(id,bucket_name) VALUES($1,$2)", [
        bucketId,
        bucketId,
      ]);
      await db.pool.query(
        "INSERT INTO media.s3_objects(file_id,asset_group_id,bucket_id,object_key) SELECT id,asset_group_id,$1,id::text FROM media.files WHERE asset_group_id=$2",
        [bucketId, groupId],
      );
      const statements: string[] = [];
      const connection = drizzle(db.pool, {
        schema,
        logger: {
          logQuery(query) {
            statements.push(query);
          },
        },
      });
      const repository = await Repository.create({
        db: connection,
        dbosDataSource: undefined as never,
      });
      const loaders = new Loader(repository, { projectId, organizationId });
      const page = await repository.file.getConnection({
        ownerId: projectId,
        organizationId,
        first: size,
      });
      expect(page.edges).toHaveLength(size);
      await Promise.all(
        page.edges.map(async ({ nodeId }) => {
          const file = await loaders.fileAny.load(nodeId);
          expect(file).toBeTruthy();
          await Promise.all([
            loaders.fileUsage.load(nodeId),
            loaders.s3Object.load(nodeId),
            loaders.delivery.load(file!.assetGroupId),
            ...Array.from({ length: 4 }, () => loaders.state.load(nodeId)),
          ]);
        }),
      );
      expect(statements.length).toBeLessThanOrEqual(8);
    },
  );

  it.each([true, false])(
    "same command has one write, rollback=%s",
    async (rollback) => {
      const { tx, receipts, groups } = fixture();
      const ctx = { commandId: randomUUID(), requestHash: "same" };
      const owner = randomUUID();
      let executions = 0;
      const run = () =>
        receipts.once(ctx, "fileUpdate:0", async () => {
          executions++;
          const group = await groups.provision("project", owner, ctx.commandId, ctx.commandId);
          return { id: group!.id, createdAt: new Date(1), exact: "2026-01-01T12:00:00.123456Z" };
        });
      const result = await contend(db.pool, tx, run, run, rollback);
      expect(executions).toBe(rollback ? 2 : 1);
      expect(await tx.run(run)).toEqual(result);
      expect(result.createdAt).toBeInstanceOf(Date);
      expect(result.exact).toBe("2026-01-01T12:00:00.123456Z");
      await expect(
        tx.run(() =>
          receipts.once({ ...ctx, requestHash: "other" }, "fileUpdate:1", async () => true),
        ),
      ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    },
    15000,
  );
  async function media() {
    return Repository.create({
      db: drizzle(db.pool, { schema }),
      dbosDataSource: undefined as never,
    });
  }

  const description = {
    origin: "UPLOAD" as const,
    originalName: "small.png",
    mimeType: "image/png",
    ext: "png",
  };
  async function capacity(max: number, bytes: number) {
    const repo = await media();
    const { ManagedUpload } = await import("../repositories/ManagedUpload.js");
    const storage = {
      putObject: jest.fn(async () => ({ etag: "etag" })),
      deleteObject: jest.fn(async () => {}),
    };
    const upload = new ManagedUpload(repo, storage as never);
    const organizationId = randomUUID();
    const project = () => ({
      ownerType: "project" as const,
      ownerId: randomUUID(),
      organizationId,
    });
    const usage = (id = organizationId) => storageUsage(repo.txManager.getConnection(), id);
    const update = (revision: number, size: number, limit: number) =>
      repo.txManager.run(() =>
        installMediaPolicy(repo.txManager.getConnection(), {
          service: "media",
          scope: "organization",
          target: organizationId,
          revision,
          limits: {
            "media.storageBytes": { kind: "GAUGE", unit: "bytes", mode: "HARD", value: size },
            "media.maxFileBytes": { kind: "MAX", unit: "bytes", mode: "HARD", value: limit },
          },
        }),
      );
    await update(1, bytes, max);
    await repo.bucket.ensureSystem("test", "local", "https://example.test");
    return { upload, repo, storage, organizationId, project, usage, update };
  }

  it("SC-m4us rechecks the file limit at registration but replays a committed attempt", async () => {
    const { upload, repo, project, update } = await capacity(5, 10);
    const owner = project();
    const stored = await upload.store(owner, Buffer.alloc(5), description);
    const register = () => repo.txManager.run(() => upload.register(owner, stored, description));
    await update(2, 10, 4);
    await expect(register()).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
    await update(3, 10, 5);
    const { file } = await register();
    await update(4, 10, 4);
    expect((await register()).file.id).toBe(file.id);
  });

  it("SC-m4us SC-m4gc serializes the last bytes, replays registration and charges trash until deletion", async () => {
    const { upload, repo, storage, organizationId, project, usage, update } = await capacity(10, 5);
    const race = await Promise.allSettled(
      [project(), project()].map(async (owner) => ({
        owner,
        stored: await upload.store(owner, Buffer.alloc(5), description),
      })),
    );
    const winner = race.find((r) => r.status === "fulfilled");
    expect(race.filter((r) => r.status === "rejected")).toMatchObject([
      { reason: { code: "LIMIT_EXCEEDED" } },
    ]);
    expect(storage.putObject).toHaveBeenCalledTimes(1);
    expect(await usage()).toEqual({ value: 5, reserved: 5 });
    if (winner?.status !== "fulfilled") {
      throw Error("No accepted upload");
    }
    const { owner, stored } = winner.value;
    const register = () => repo.txManager.run(() => upload.register(owner, stored, description));
    const { file } = await register();
    expect((await register()).file.id).toBe(file.id);
    await upload.compensate(stored.attemptId);
    expect(storage.deleteObject).not.toHaveBeenCalled();
    expect(await usage()).toEqual({ value: 5, reserved: 0 });
    const states = repo.fileDeletionState;
    await repo.txManager.run(async () => {
      await states.softDeleteIfEligible(file.id);
      await repo.file.softDelete(file.id);
    });
    const report = await update(2, 0, 1);
    expect(report.observations).toMatchObject([{ target: organizationId, value: 5, reserved: 0 }]);
    await expect(upload.upload(project(), Buffer.alloc(1), description)).rejects.toMatchObject({
      code: "LIMIT_EXCEEDED",
    });
    const generation = (await states.findByFileId(file.id))!.generation;
    const token = (await states.claim(file.id, generation, "workflow"))!;
    expect(await states.authorizeStorage(token)).toMatchObject({ requestId: expect.any(String) });
    const finalize = (id: string) =>
      repo.txManager.run(async () => {
        await repo.file.lockById(file.id);
        return states.finalize(token, id);
      });
    const unrelated = randomUUID();
    await expect(finalize(unrelated)).rejects.toThrow("MEDIA_DELETE_AUTHORITY_LOST");
    expect(await usage(unrelated)).toEqual({ value: 0, reserved: 0 });
    expect(await usage()).toEqual({ value: 5, reserved: 0 });
    await storage.deleteObject();
    expect(await finalize(organizationId)).toMatchObject({ fileId: file.id, organizationId });
    expect(await finalize(organizationId)).toBeNull();
    expect(await usage()).toEqual({ value: 0, reserved: 0 });
  });

  it("SC-m4ub SC-m4ur drops only unwritten reservations and charges an uncertain PUT until confirmed GC", async () => {
    const { upload, repo, storage, project, usage, update } = await capacity(8, 7);
    const owner = project();
    await expect(
      upload.withStream(owner, 100, async (stream) => {
        expect(stream.max).toBe(8);
        await stream.accept(2);
        expect(await usage()).toEqual({ value: 7, reserved: 7 });
        await stream.accept(9);
      }),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
    expect(await usage()).toEqual({ value: 0, reserved: 0 });
    expect(storage.putObject).not.toHaveBeenCalled();
    await expect(
      upload.withStream(owner, 100, async (stream) => {
        await stream.accept(2, true);
        expect(await usage()).toEqual({ value: 2, reserved: 2 });
        await stream.accept(5);
        await update(2, 7, 4);
        return upload.store(owner, Buffer.alloc(5), description, undefined, stream);
      }),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
    expect(await usage()).toEqual({ value: 0, reserved: 0 });
    storage.putObject.mockRejectedValueOnce(Error("PUT acknowledgement lost"));
    await expect(upload.upload(owner, Buffer.alloc(4), description)).rejects.toThrow(
      "PUT acknowledgement lost",
    );
    expect(await usage()).toEqual({ value: 4, reserved: 4 });
    const group = await repo.assetGroup.findByOwner("project", owner.ownerId);
    const attempts = await upload.expired(null, new Date().toISOString(), group!.id);
    expect(attempts).toMatchObject([
      { abandoned: true, organization_id: owner.organizationId, project_id: owner.ownerId },
    ]);
    const id = attempts[0]!.id;
    storage.deleteObject.mockRejectedValueOnce(Error("Storage unavailable"));
    await expect(upload.compensate(id)).rejects.toThrow("Storage unavailable");
    expect(await usage()).toEqual({ value: 4, reserved: 4 });
    await upload.compensate(id);
    await upload.compensate(id);
    expect(storage.deleteObject).toHaveBeenCalledTimes(2);
    expect(await usage()).toEqual({ value: 0, reserved: 0 });
  });

  it("SC-m4us charges shared organization files and excludes personal avatars and external references", async () => {
    const { upload, repo, organizationId, project, usage } = await capacity(1, 8);
    const owner = { ownerType: "organization" as const, ownerId: organizationId };
    const file = await upload.withStream(owner, 128, async (stream) => {
      await stream.accept(3);
      expect(await usage()).toEqual({ value: 8, reserved: 8 });
      return upload.upload(owner, Buffer.alloc(3), description, undefined, stream);
    });
    expect(await usage()).toEqual({ value: 3, reserved: 0 });
    await repo.file.create(file.assetGroupId, {
      provider: "URL",
      sizeBytes: 100,
      url: "https://example.test/p",
    });
    await expect(upload.upload(project(), Buffer.alloc(2), description)).rejects.toMatchObject({
      code: "FILE_TOO_LARGE",
    });
    await expect(upload.upload(owner, Buffer.alloc(6), description)).rejects.toMatchObject({
      code: "LIMIT_EXCEEDED",
    });
    const profile = { ownerType: "user_profile" as const, ownerId: randomUUID() };
    await upload.upload(profile, Buffer.alloc(12), description);
    expect(await usage()).toEqual({ value: 3, reserved: 0 });
    expect(await usage(profile.ownerId)).toEqual({ value: 0, reserved: 0 });
  });

  it("SC-uj47 keeps the closing owner until a stalled URL worker actually terminates", async () => {
    const repo = await media();
    const context = { projectId: randomUUID(), organizationId: randomUUID() };
    const jobId = randomUUID();
    const group = (await repo.txManager.run(() =>
      repo.assetGroup.provision("project", context.projectId, randomUUID(), context.organizationId),
    ))!;
    await repo.txManager.run(async () => {
      await repo.urlUploadJob.create(context, jobId, ["https://example.test/one"], "admission");
      await repo.urlUploadJob.markAdmitted(context, jobId);
      await repo.urlUploadJob.updateItem(context, jobId, 0, "PROCESSING", null, null, "worker");
      await repo.assetGroup.closeProvision("project", context.projectId);
    });
    expect(await repo.assetGroup.finishClosure(group.id)).toBe(false);
    let status: string | undefined;
    const { OwnerClosure } = await import("../lifecycle/OwnerClosure.js");
    const closure = new OwnerClosure(
      {
        repository: repo,
        workflow: {
          retrieve: (id: string) => ({
            getStatus: async () => (id === "worker" ? { status } : undefined),
          }),
        },
      } as never,
      {} as never,
    );
    expect(await closure.drain(group.id)).toBe(false);
    status = "PENDING";
    expect(await closure.drain(group.id)).toBe(false);
    status = "ERROR";
    expect(await closure.drain(group.id)).toBe(true);
    expect(await repo.urlUploadJob.read(context, jobId)).toBeNull();
  });

  it("waits for a live delete and accepts only the exact repaired failure on a closed owner", async () => {
    const repo = await media();
    const { tx, groups, files, states } = fixture();
    const group = (await tx.run(() =>
      groups.provision("project", randomUUID(), randomUUID(), randomUUID()),
    ))!;
    const file = await files.create(group.id, {
      provider: "URL",
      url: "https://example.test/object",
    });
    const state = await states.create(file.id);
    await files.softDelete(file.id);
    await states.softDeleteIfEligible(file.id);
    const token = (await states.claim(file.id, state.generation, "active"))!;
    await tx.run(() => groups.closeProvision("project", group.ownerId));
    const collection = new CollectionRepository(repo);
    const batch = () =>
      repo.txManager.run(() => collection.closureBatch({ ...group, closing: true }));
    expect(await batch()).toBeNull();
    expect(await states.failClaim(token, "storage refused")).toBe(true);
    expect(await batch()).toBeNull();
    const clear = async (generation: string) =>
      (
        await db.pool.query(
          "SELECT media.clear_closed_failure($1,$2,$3,failed_at) AS ok FROM media.file_deletion_states WHERE file_id=$2",
          [group.id, file.id, generation],
        )
      ).rows[0].ok;
    expect(await clear(randomUUID())).toBe(false);
    expect(await clear(state.generation)).toBe(true);
    expect(await clear(state.generation)).toBe(false);
    expect(await batch()).toMatchObject([{ fileId: file.id }]);
  });

  it("SC-pc48 retries a closed profile deletion without inventing a tenant or releasing unrelated refs", async () => {
    const repo = await media();
    const user = randomUUID();
    const group = await repo.txManager.run(() =>
      repo.assetGroup.create({ ownerType: "user_profile", ownerId: user }),
    );
    const file = await repo.file.create(group.id, {
      provider: "S3",
      url: "https://example.test/avatar",
    });
    await repo.fileDeletionState.create(file.id);
    const bucketId = randomUUID();
    await db.pool.query("INSERT INTO media.buckets(id,bucket_name) VALUES($1,$2)", [
      bucketId,
      bucketId,
    ]);
    await repo.s3Object.create(group.id, {
      fileId: file.id,
      bucketId,
      objectKey: "avatar",
      storageClass: "STANDARD",
    });
    await db.pool.query(
      "INSERT INTO media.file_back_refs(file_id,service,entity_type,entity_id,role) VALUES($1,'iam','user',$2,'avatar'),($1,'other','user',$2,'avatar')",
      [file.id, user],
    );
    const now = new Date().toISOString();
    const deleted: unknown[] = [];
    const profiles = new ProfileCollection(repo, {
      deleteObjectOnce: async (object: unknown) => {
        deleted.push(object);
        if (deleted.length === 1) {
          throw new Error("storage timeout");
        }
      },
    } as never);
    await repo.txManager.run(() => repo.assetGroup.closeProvision("user_profile", user));
    expect(await profiles.batch(now, group.id)).toEqual([]);
    const other = await db.pool.query(
      "DELETE FROM media.file_back_refs WHERE file_id=$1 RETURNING service",
      [file.id],
    );
    expect(other.rows).toEqual([{ service: "other" }]);
    expect(await profiles.batch(now, group.id)).toEqual([{ id: file.id }]);
    await expect(profiles.remove(file.id, now)).rejects.toThrow("storage timeout");
    expect(await repo.fileDeletionState.restore(file.id)).toMatchObject({ success: false });
    expect(await profiles.remove(file.id, now)).toBe(true);
    expect(deleted).toEqual(Array.from({ length: 2 }, () => ({ bucket: bucketId, key: "avatar" })));
    expect(
      (
        await db.pool.query("SELECT FROM media.profile_deletion_receipt WHERE file_id=$1", [
          file.id,
        ])
      ).rowCount,
    ).toBe(1);
    expect(
      (await db.pool.query("SELECT FROM media.deletion_receipt WHERE file_id=$1", [file.id]))
        .rowCount,
    ).toBe(0);
    expect(await repo.assetGroup.finishClosure(group.id)).toBe(true);
  });

  it("bulk linking locks active files and ignores duplicate and trashed targets", async () => {
    const repo = await media();
    const group = (await repo.txManager.run(() =>
      repo.assetGroup.provision("project", randomUUID(), randomUUID(), randomUUID()),
    ))!;
    const active = await repo.file.create(group.id, {
      provider: "URL",
      url: "https://example.test/active",
    });
    const trash = await repo.file.create(group.id, {
      provider: "URL",
      url: "https://example.test/trash",
    });
    await repo.file.softDelete(trash.id);
    const target = {
      ownerType: "project" as const,
      ownerId: group.ownerId,
      service: "catalog",
      entityType: "product",
      entityId: randomUUID(),
      items: [active, active, trash].map(({ id }) => ({ fileId: id, role: "image" })),
    };
    expect(await repo.fileBackRef.linkMany(target)).toEqual({ linkedCount: 1 });
    expect(await repo.fileBackRef.linkMany(target)).toEqual({ linkedCount: 0 });
    expect(await repo.fileBackRef.countByFileId(trash.id)).toBe(0);
  });

  it("loads a public derived source only through its same-group parent", async () => {
    const repo = await media();
    const group = (await repo.txManager.run(() =>
      repo.assetGroup.provision("project", randomUUID(), randomUUID(), randomUUID()),
    ))!;
    const parent = await repo.file.create(group.id, {
      provider: "URL",
      url: "https://example.test/video",
    });
    const source = await repo.file.create(group.id, {
      provider: "S3",
      origin: "DERIVED",
      url: "https://example.test/derived",
    });
    await repo.mediaSource.create({
      mediaFileId: parent.id,
      sourceFileId: source.id,
      kind: "VIDEO",
      format: "mp4",
    });
    expect(await repo.mediaSource.getByMediaFileIds([parent.id])).toMatchObject([
      { preparedFile: { id: source.id } },
    ]);
    await repo.file.softDelete(source.id);
    expect(await repo.mediaSource.getByMediaFileIds([parent.id])).toEqual([]);

    // A source of another asset group is a corrupted relation; nothing of its file is returned.
    const other = (await repo.txManager.run(() =>
      repo.assetGroup.provision("project", randomUUID(), randomUUID(), randomUUID()),
    ))!;
    const foreign = await repo.file.create(other.id, {
      provider: "URL",
      url: "https://example.test/foreign",
    });
    await repo.mediaSource.create({
      mediaFileId: parent.id,
      sourceFileId: foreign.id,
      kind: "IMAGE",
      format: "png",
    });
    expect(await repo.mediaSource.getByMediaFileIds([parent.id])).toMatchObject([
      { sourceFileId: foreign.id, preparedFile: null },
    ]);
  });

  it("SC-pe47 stages private evidence once, supports replay and protects the claimed file", async () => {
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
      entityType: "app.evidence",
      entityId: randomUUID(),
      role: "app.evidence",
    };
    const stage = () =>
      upload.upload(
        owner,
        Buffer.from("proof"),
        {
          origin: "GENERATED",
          access: "PRIVATE",
          privateOwner: "app",
          evidence: true,
          ext: "pdf",
          mimeType: "application/pdf",
          originalName: "proof.pdf",
        },
        { key: "one", fingerprint: "fingerprint", link },
      );
    const file = await stage();
    expect((await stage()).id).toBe(file.id);
    expect(storage.putObject).toHaveBeenCalledTimes(1);
    expect(await repo.fileBackRef.countByFileId(file.id)).toBe(0);
    const collection = new CollectionRepository(repo);
    const expired = () =>
      collection.batch("expired", new Date(Date.now() + 25 * 3600_000).toISOString(), null);
    expect((await expired()).map((row) => row.fileId)).toContain(file.id);
    expect(
      await repo.txManager.run(() => repo.fileBackRef.linkPrivate({ ...link, fileId: file.id })),
    ).toMatchObject({ code: "LINKED" });
    expect(await repo.fileBackRef.countByFileId(file.id)).toBe(1);
    expect((await expired()).map((row) => row.fileId)).not.toContain(file.id);
    await expect(
      repo.assetGroup.getOrCreate({ ownerType: "project", ownerId: owner.ownerId }),
    ).rejects.toThrow("MEDIA_OWNER_MISMATCH");
  });

  it("SC-pc47 filters protected files before the 5000-row collection budget", async () => {
    const repo = await media();
    const group = (await repo.txManager.run(() =>
      repo.assetGroup.provision("project", randomUUID(), randomUUID(), randomUUID()),
    ))!;
    await db.pool.query(
      `WITH inserted AS (
      INSERT INTO media.files(id,asset_group_id,provider,origin,auto_collect,url,created_at)
      SELECT gen_random_uuid(),$1,'S3','DERIVED',true,'https://example.test/protected','2001-01-01' FROM generate_series(1,5001) RETURNING id
    ), states AS (INSERT INTO media.file_deletion_states(file_id) SELECT id FROM inserted)
      INSERT INTO media.file_back_refs(file_id,service,entity_type,entity_id,role)
      SELECT id,'iam','user','user','avatar' FROM inserted`,
      [group.id],
    );
    const detached = await repo.file.create(group.id, {
      provider: "S3",
      origin: "DERIVED",
      autoCollect: true,
      url: "https://example.test/detached",
    });
    await repo.fileDeletionState.create(detached.id);
    const targets = await new CollectionRepository(repo).batch(
      "expired",
      new Date().toISOString(),
      null,
    );
    expect(targets.map((row) => row.fileId)).toContain(detached.id);
    const selected = await db.pool.query(
      "SELECT id FROM media.files WHERE asset_group_id=$1 AND id=ANY($2)",
      [group.id, targets.map((row) => row.fileId)],
    );
    expect(selected.rows).toEqual([{ id: detached.id }]);
  }, 15000);

  it.each([false, true])(
    "SC-lg01 SC-lg02 SC-hd47 a prepared logo keeps its file from a waiting deletion, rollback=%s",
    async (rollback) => {
      const repo = await media();
      const organizationId = randomUUID();
      const group = (await repo.txManager.run(() =>
        repo.assetGroup.provision("organization", organizationId, randomUUID(), organizationId),
      ))!;
      const file = await repo.file.create(group.id, {
        provider: "S3",
        url: "https://example.test/logo",
      });
      const { generation } = await repo.fileDeletionState.create(file.id);
      const removal = await contend(
        db.pool,
        repo.txManager as never,
        () =>
          repo.fileBackRef.logoAttachment({
            operation: "prepare",
            fileId: file.id,
            organizationId,
            attachmentId: randomUUID(),
          }),
        () => moveToTrash(repo, file.id, true),
        rollback,
      );
      const deletedAt = (await repo.file.findAnyById(file.id))!.deletedAt;
      const token = await repo.fileDeletionState.claim(file.id, generation, "removal");
      if (rollback) {
        expect(removal).toMatchObject({ ok: true, changed: true });
        expect(deletedAt).not.toBeNull();
        expect(token).not.toBeNull();
      } else {
        expect(removal).toMatchObject({ ok: false, code: "FILE_IN_USE" });
        expect(deletedAt).toBeNull();
        expect(token).toBeNull();
        expect(await repo.fileBackRef.countByFileId(file.id)).toBe(1);
      }
    },
    15000,
  );

  it("SC-gc2x a file becomes a candidate only after its retention is strictly exceeded", async () => {
    const repo = await media();
    const group = (await repo.txManager.run(() =>
      repo.assetGroup.provision("project", randomUUID(), randomUUID(), randomUUID()),
    ))!;
    const file = await repo.file.create(group.id, {
      provider: "URL",
      url: "https://example.test/boundary",
    });
    await repo.fileDeletionState.create(file.id);
    await repo.fileDeletionState.softDeleteIfEligible(file.id);
    await repo.file.softDelete(file.id, "2020-01-01T00:00:00.000000Z");
    const collection = new CollectionRepository(repo);
    const candidates = async (at: string) =>
      (await collection.batch("trash", at, null)).map((row) => row.fileId);
    expect(await candidates("2020-01-31T00:00:00.000Z")).not.toContain(file.id);
    expect(await candidates("2020-01-31T00:00:00.001Z")).toContain(file.id);
  });
});
