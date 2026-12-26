import { randomUUID } from "node:crypto";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import {
  ExternalFileDocument,
  FileLifecycleAction,
  FileStateScope,
  LibraryFileDeleteDocument,
  MediaSourceOperationAction,
  MediaType,
  MigrationDeleteAttachedDocument,
  MigrationFileDocument,
  MigrationFileSourcesDocument,
} from "../../../../../codegen/graphql.js";
import { query } from "../../../../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { fileId, imageServer, inWindow, mediaLibrary } from "../../../../../fixtures/media.js";
import { session } from "../../../../../fixtures/session.js";
import { mediaStorage } from "../../../../../fixtures/storage.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";
import { finishedWorkflows } from "../../../../../fixtures/workflows.js";

zaytraTest(
  {
    sc: ["SC-ds47", "SC-du47"],
    surfaces: ["Mutation.fileDelete", "Query.file"],
    aspect: "validation",
    title: "prepared sources resolve through the parent and blocked deletes report usage",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const { fileCreate } = await graphql(
      request,
      endpoints.gateway,
      ExternalFileDocument,
      { externalId: owner.suffix, name: "movie", url: "https://assets.invalid/" + owner.suffix },
      owner.headers,
    );
    expect(fileCreate.userErrors).toEqual([]);
    const id = fileCreate.file!.id;
    const parent = decodeGlobalIdByType(id, GlobalIdEntity.File);
    const database = endpoints.databases.business;
    const [source] = await query(
      database,
      `INSERT INTO media.files(id,asset_group_id,provider,origin,url)
    SELECT gen_random_uuid(),asset_group_id,'S3','DERIVED','https://assets.invalid/rendition' FROM media.files WHERE id=$1 RETURNING id`,
      [parent],
    );
    await query(database, "INSERT INTO media.file_deletion_states(file_id) VALUES($1)", [
      source.id,
    ]);
    await query(
      database,
      "INSERT INTO media.media_sources(media_file_id,source_file_id,kind,format) VALUES($1,$2,'VIDEO','mp4')",
      [parent, source.id],
    );
    await query(
      database,
      "INSERT INTO media.file_back_refs(file_id,service,entity_type,entity_id,role) VALUES($1,'catalog','product',$2,'video')",
      [parent, owner.suffix],
    );
    const sourceId = encodeGlobalIdByType(source.id, GlobalIdEntity.File);
    const { file } = await graphql(
      request,
      endpoints.gateway,
      MigrationFileSourcesDocument,
      { id },
      owner.headers,
    );
    expect(file?.sources).toEqual([
      { sourceFile: { id: sourceId, originUrl: "https://assets.invalid/rendition" } },
    ]);
    const direct = await graphql(
      request,
      endpoints.gateway,
      MigrationFileDocument,
      { id: sourceId },
      owner.headers,
    );
    expect(direct.file).toBeNull();
    const { fileDelete } = await graphql(
      request,
      endpoints.gateway,
      MigrationDeleteAttachedDocument,
      { id },
      owner.headers,
    );
    expect(fileDelete).toEqual({
      deletedFileId: null,
      usage: { fileActive: true, totalCount: 1, byEntity: [{ entityType: "product", count: 1 }] },
      userErrors: [{ code: "FILE_IN_USE" }],
    });
  },
);

const surface = "Mutation.fileDelete";
const unknown = () => encodeGlobalIdByType(randomUUID(), GlobalIdEntity.File);

zaytraTest(
  {
    sc: ["SC-fd1b", "SC-fd3p", "SC-fd7q", "SC-fd6s"],
    surfaces: [surface, "Query.file", "Query.files"],
    workflow: "media.fileDelete",
    aspect: "happy-path",
    title: "the first deletion moves one file to the trash, keeps its object and is recorded once",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const s3 = await mediaStorage();
    const { id, key, buffer } = await library.upload("#224466");
    try {
      const neighbour = await library.external();
      const source = await library.external();
      const { Create } = MediaSourceOperationAction;
      const values = { kind: "image", format: "png" };
      const linked = await library.update(id, {
        sources: [{ action: Create, sourceFileId: source, values }],
      });
      expect(linked.userErrors).toEqual([]);
      const before = await library.rows(id);
      const others = [await library.rows(neighbour), await library.rows(source)];

      expect(await library.remove(id)).toEqual({ deletedFileId: id, usage: null, userErrors: [] });

      expect(await library.read(id)).toBeNull();
      const ids = async (state: FileStateScope) =>
        (await library.list({ state })).nodes.map((file) => file.id);
      expect((await ids(FileStateScope.Active)).sort()).toEqual([neighbour, source].sort());
      expect(await ids(FileStateScope.Deleted)).toEqual([id]);
      const after = await library.rows(id);
      expect(after.file.deleted_at).toEqual(expect.any(String));
      expect(after).toEqual({
        ...before,
        file: { ...before.file, deleted_at: after.file.deleted_at },
        state: { ...before.state, deletion_state: "SOFT_DELETED" },
      });
      expect((await s3.statObject("media", key)).size).toBe(buffer.length);
      expect([await library.rows(neighbour), await library.rows(source)]).toEqual(others);

      expect(await library.events(id, "fileDeleted")).toMatchObject([
        {
          scope_id: library.organizationId,
          subject_id: fileId(id),
          actor_type: "user",
          actor_id: library.userId,
          payload: { fileId: fileId(id), projectId: library.projectId },
        },
      ]);
      const audits = await library.audits(id, "fileDeleted");
      expect(audits).toMatchObject([
        {
          command: "fileDelete",
          action: "DELETE",
          operations: [{ position: 0, type: "fileDelete", action: "DELETE" }],
          applications: [
            {
              positions: [0],
              appliedAt: expect.any(String),
              applicationSequence: expect.stringMatching(/^[1-9]\d*$/),
            },
          ],
        },
      ]);
      await finishedWorkflows(endpoints.databases.zaytra_dbos, library.owner, "media.fileDelete");
    } finally {
      await s3.removeObject("media", key);
    }
  },
);

zaytraTest(
  {
    sc: ["SC-fd1c", "SC-fd2w", "SC-fd2x"],
    surface,
    aspects: ["tenant-isolation", "validation"],
    title: "a foreign, missing or already deleting file is refused without a change",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const outsider = await mediaLibrary(request, endpoints);
    const foreign = await outsider.external();
    const before = await outsider.rows(foreign);
    for (const id of [foreign, unknown()]) {
      for (const permanent of [false, true]) {
        expect(await library.remove(id, permanent)).toMatchObject({
          deletedFileId: null,
          usage: null,
          userErrors: [{ code: "FILE_NOT_FOUND" }],
        });
      }
      expect(await library.events(id, "fileDeleted")).toEqual([]);
    }
    expect(await outsider.rows(foreign)).toEqual(before);
    expect(await library.remove(library.owner.project.id)).toMatchObject({
      deletedFileId: null,
      userErrors: [{ code: "INVALID_ID", field: ["fileId"] }],
    });

    const running = await library.external();
    await library.trash(running);
    await library.startDeleting(running);
    const claimed = await library.rows(running);
    for (const permanent of [false, true]) {
      // The first command of this file was sent in window 0 or later, so leave its window.
      const result = await inWindow(10, () => library.remove(running, permanent));
      expect(result).toMatchObject({
        deletedFileId: null,
        userErrors: [{ code: "FILE_BEING_DELETED" }],
      });
    }
    expect(await library.rows(running)).toEqual(claimed);
    expect(await library.events(running, "fileHardDeleted")).toEqual([]);
  },
);

zaytraTest(
  {
    sc: ["SC-fd0j", "SC-fd0k"],
    surface,
    aspect: "validation",
    title: "active uses block the deletion with counts only, and former uses do not",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const image = await library.external({}, { mediaType: MediaType.Image });
    const video = await library.external({}, { previewFileId: image });
    const gallery = await library.external();
    const linked = await library.update(gallery, {
      sources: [
        {
          action: MediaSourceOperationAction.Create,
          sourceFileId: image,
          values: { kind: "image", format: "png" },
        },
      ],
    });
    expect(linked.userErrors).toEqual([]);
    const products = [randomUUID(), randomUUID()];
    for (const product of products) {
      await library.use(image, "product", product);
    }
    const before = await library.rows(image);

    const refused = await library.remove(image);
    expect(refused).toMatchObject({
      deletedFileId: null,
      usage: {
        totalCount: 4,
        fileActive: true,
        byEntity: [
          { entityType: "preview", count: 1 },
          { entityType: "product", count: 2 },
          { entityType: "source", count: 1 },
        ],
      },
      userErrors: [{ code: "FILE_IN_USE" }],
    });
    for (const id of [...products, fileId(video), fileId(gallery)]) {
      expect(JSON.stringify(refused)).not.toContain(id);
    }
    expect(await library.rows(image)).toEqual(before);
    expect(await library.events(image, "fileDeleted")).toEqual([]);

    await library.db("DELETE FROM media.file_back_refs WHERE file_id=$1", [fileId(image)]);
    await library.trash(video);
    await library.trash(gallery);
    // Both files in the trash still point to the image.
    expect((await library.rows(video)).file.preview_file_id).toBe(fileId(image));
    expect((await library.rows(gallery)).sources).toHaveLength(1);
    expect(await inWindow(10, () => library.remove(image))).toMatchObject({
      deletedFileId: image,
      userErrors: [],
    });
    expect((await library.rows(image)).state.deletion_state).toBe("SOFT_DELETED");
  },
);

zaytraTest(
  {
    sc: ["SC-fd3q", "SC-fd6t", "SC-fd4g"],
    surface,
    aspect: "idempotency",
    title: "a repeated deletion changes nothing, and a permanent one finishes from the trash",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const id = await library.external();
    await inWindow(0, () => library.trash(id));
    // A reference that appears later does not turn the repeated deletion into an error.
    await library.use(id, "product", id);
    const trashed = await library.rows(id);
    // The next window makes this a new command instead of a retry.
    await inWindow(1, () => library.trash(id));
    expect(await library.rows(id)).toEqual(trashed);
    expect(await library.events(id, "fileDeleted")).toHaveLength(1);

    await library.db("DELETE FROM media.file_back_refs WHERE file_id=$1", [fileId(id)]);
    expect(await inWindow(2, () => library.remove(id, true))).toMatchObject({
      deletedFileId: id,
      userErrors: [],
    });
    expect((await library.rows(id)).file).toBeNull();
    expect(await library.events(id, "fileDeleted")).toHaveLength(1);
    expect(await library.events(id, "fileHardDeleted")).toHaveLength(1);
  },
);

zaytraTest(
  {
    sc: "SC-fd0n",
    surface,
    aspect: "idempotency",
    title: "a permanent deletion does not join a soft one of the same window, but joins its own",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const id = await library.external();
    await inWindow(0, () => library.trash(id));
    expect((await library.rows(id)).state.deletion_state).toBe("SOFT_DELETED");
    const removal = { deletedFileId: id, usage: null, userErrors: [] };
    expect(await inWindow(0, () => library.remove(id, true))).toEqual(removal);
    expect((await library.rows(id)).file).toBeNull();
    // The file is gone, and the retry still gets the stored result.
    expect(await inWindow(0, () => library.remove(id, true))).toEqual(removal);
    expect(await library.events(id, "fileDeleted")).toHaveLength(1);
    expect(await library.events(id, "fileHardDeleted")).toHaveLength(1);
  },
);

zaytraTest(
  {
    sc: "SC-fd5u",
    surfaces: [surface, "Mutation.fileUpdate"],
    aspect: "validation",
    title: "an update and a permanent deletion of one file run one after the other",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    for (let round = 0; round < 3; round++) {
      const id = await library.external({ altText: "Before" });
      const [updated, removed] = await Promise.all([
        library.update(id, { fields: { altText: "After" } }),
        library.remove(id, true),
      ]);
      expect(removed).toMatchObject({ deletedFileId: id, userErrors: [] });
      const updates = await library.audits(id, "fileUpdated");
      if (updated.operationResults.length === 0) {
        expect(updated.userErrors).toEqual([{ code: "NOT_FOUND", field: ["fileId"] }]);
        expect(updates).toEqual([]);
        continue;
      }
      // The update was accepted first, so it was applied before the file reached the trash.
      expect(updated.operationResults).toMatchObject([{ applied: true, errors: [] }]);
      const [deletion] = await library.audits(id, "fileDeleted");
      const sequence = (audit: { applications: { applicationSequence: string }[] }) =>
        Number(audit.applications[0]!.applicationSequence);
      expect(updates).toHaveLength(1);
      expect(sequence(updates[0])).toBeLessThan(sequence(deletion));
    }
  },
);

zaytraTest(
  {
    sc: ["SC-fd4f", "SC-hd5u", "SC-hd6s", "SC-hd8n", "SC-cl1b", "SC-cl2x", "SC-cl3p", "SC-cl5u"],
    surface,
    workflows: ["media.fileHardDelete", "media.fileDeleteCleanup"],
    aspect: "happy-path",
    title: "a permanent deletion removes the object, the rows of the file and nothing else",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const s3 = await mediaStorage();
    const target = await library.upload("#335577");
    const neighbour = await library.upload("#335588");
    try {
      const id = target.id;
      const source = await library.external();
      const video = await library.external({}, { mediaType: MediaType.Video });
      const setup = [
        await library.update(id, {
          fields: { mediaType: MediaType.Image },
          sources: [
            {
              action: MediaSourceOperationAction.Create,
              sourceFileId: source,
              values: { kind: "image", format: "png" },
            },
          ],
        }),
        await library.update(video, { fields: { previewFileId: id } }),
      ];
      expect(setup.flatMap(({ userErrors }) => userErrors)).toEqual([]);
      await library.trash(video);
      const { file, object } = await library.rows(id);
      const owned = async () => ({
        neighbour: await library.rows(neighbour.id),
        source: await library.rows(source),
        group: await library.db("SELECT * FROM media.asset_groups WHERE id=$1", [
          file.asset_group_id,
        ]),
        bucket: await library.db("SELECT * FROM media.buckets WHERE id=$1", [object.bucket_id]),
      });
      const before = await owned();
      expect(before.group).toHaveLength(1);
      expect(before.bucket).toHaveLength(1);

      expect(await library.remove(id, true)).toEqual({
        deletedFileId: id,
        usage: null,
        userErrors: [],
      });

      await expect(s3.statObject("media", target.key)).rejects.toMatchObject({ code: "NotFound" });
      expect((await s3.statObject("media", neighbour.key)).size).toBe(neighbour.buffer.length);
      expect(await library.rows(id)).toEqual({
        file: null,
        state: null,
        external: null,
        object: null,
        sources: [],
        refs: 0,
      });
      expect(await owned()).toEqual(before);
      expect((await library.rows(video)).file.preview_file_id).toBeNull();

      expect(await library.events(id, "fileDeleted")).toHaveLength(1);
      expect(await library.events(id, "fileHardDeleted")).toEqual([
        {
          event_id: expect.any(String),
          scope_id: library.organizationId,
          user_id: null,
          emit_key: `file:hardDeleted:${fileId(id)}`,
          payload: { fileId: fileId(id) },
          subject_type: "file",
          subject_id: fileId(id),
          actor_type: "service",
          actor_id: null,
        },
      ]);
      // The owner was stored with the removal, and the acknowledgement follows the event.
      const [receipt] = await library.db(
        `SELECT organization_id,owner_type,owner_id,workflow_id,accepted_at IS NOT NULL AS accepted
         FROM media.deletion_receipt WHERE file_id=$1`,
        [fileId(id)],
      );
      expect(receipt).toMatchObject({
        organization_id: library.organizationId,
        owner_type: "project",
        owner_id: library.projectId,
        accepted: true,
      });
      await finishedWorkflows(
        endpoints.databases.zaytra_dbos,
        library.owner,
        "media.fileHardDelete",
        "media.fileDeleteCleanup",
      );
    } finally {
      await s3.removeObjects("media", [target.key, neighbour.key]);
    }
  },
);

zaytraTest(
  {
    sc: ["SC-hd5w", "SC-hd5x", "SC-hd5y"],
    surface,
    workflow: "media.fileHardDelete",
    aspect: "error",
    title: "removal accepts a missing object, needs its address and never calls a remote source",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const s3 = await mediaStorage();
    const gone = await library.upload("#446688");
    const unaddressed = await library.upload("#446699");
    const server = await imageServer("#4466aa");
    try {
      await s3.removeObject("media", gone.key);
      expect(await library.remove(gone.id, true)).toMatchObject({
        deletedFileId: gone.id,
        userErrors: [],
      });
      expect((await library.rows(gone.id)).file).toBeNull();
      await finishedWorkflows(endpoints.databases.zaytra_dbos, library.owner, "media.fileHardDelete");

      await library.db("DELETE FROM media.s3_objects WHERE file_id=$1", [fileId(unaddressed.id)]);
      expect(await library.remove(unaddressed.id, true)).toMatchObject({
        deletedFileId: null,
        userErrors: [{ code: "DELETION_BLOCKED" }],
      });
      expect(await library.rows(unaddressed.id)).toMatchObject({
        file: { deleted_at: expect.any(String) },
        state: {
          deletion_state: "SOFT_DELETED",
          deletion_error_code: "FATAL",
          failed_at: expect.any(String),
        },
      });
      expect((await s3.statObject("media", unaddressed.key)).size).toBe(unaddressed.buffer.length);
      expect(await library.events(unaddressed.id, "fileHardDeleted")).toEqual([]);

      const external = await library.external({ url: `${server.origin}/remote.png` });
      expect(await library.remove(external, true)).toMatchObject({
        deletedFileId: external,
        userErrors: [],
      });
      expect(await library.rows(external)).toMatchObject({ file: null, external: null });
      expect(server.downloads).toEqual([]);
    } finally {
      server.close();
      await s3.removeObjects("media", [gone.key, unaddressed.key]);
    }
  },
);

zaytraTest(
  {
    sc: "SC-mfd4",
    surface,
    aspect: "recovery",
    title: "a rejected removal keeps the accepted trash event and cannot reach a restored file",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const s3 = await mediaStorage();
    const { id, key, buffer } = await library.upload("#5577aa");
    try {
      // The storage refuses a removal from a bucket that it does not have.
      const bucket = randomUUID();
      await library.db("INSERT INTO media.buckets(id,bucket_name) VALUES($1,$2)", [bucket, bucket]);
      const { object } = await library.rows(id);
      await library.db("UPDATE media.s3_objects SET bucket_id=$2 WHERE file_id=$1", [
        fileId(id),
        bucket,
      ]);
      const send = () =>
        inWindow(0, () =>
          graphqlResponse(
            request,
            endpoints.gateway,
            LibraryFileDeleteDocument,
            { fileId: id, permanent: true },
            library.owner.headers,
          ),
        );
      expect((await send()).body?.errors).toHaveLength(1);
      expect(await library.rows(id)).toMatchObject({
        file: { deleted_at: expect.any(String) },
        state: { deletion_state: "SOFT_DELETED", deletion_error_code: "FATAL" },
      });
      expect(await library.events(id, "fileDeleted")).toHaveLength(1);

      await library.db("UPDATE media.s3_objects SET bucket_id=$2 WHERE file_id=$1", [
        fileId(id),
        object.bucket_id,
      ]);
      const restored = await library.update(id, {
        lifecycle: { action: FileLifecycleAction.Restore },
      });
      expect(restored.file).toMatchObject({ id, deletionState: "ACTIVE", deletionErrorCode: null });
      const active = await library.rows(id);

      expect((await send()).body?.errors).toHaveLength(1);
      expect(await library.rows(id)).toEqual(active);
      expect((await s3.statObject("media", key)).size).toBe(buffer.length);
      expect(await library.events(id, "fileDeleted")).toHaveLength(1);
      expect(await library.events(id, "fileHardDeleted")).toEqual([]);
    } finally {
      await s3.removeObject("media", key);
    }
  },
);

zaytraTest(
  {
    sc: ["SC-hd1b", "SC-cl1c"],
    workflows: ["media.fileHardDelete", "media.fileDeleteCleanup"],
    aspect: "auth-forbidden",
    title: "only Media itself starts the removal and its publication",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const id = await library.external();
    await library.trash(id);
    const before = await library.rows(id);
    const { generation } = before.state;
    const { projectId, organizationId } = library;
    const start = (workflow: string, params: object) =>
      request.post(`${endpoints.proxy}/__test/workflows/run`, {
        data: { workflow, idempotencyKey: `${workflow}:${id}`, params },
      });
    const refused = [
      await start("media.fileHardDelete", {
        fileId: fileId(id),
        generation,
        context: { organizationId },
      }),
      await start("media.fileDeleteCleanup", {
        fileId: fileId(id),
        generation,
        ownerType: "project",
        ownerId: projectId,
        organizationId,
      }),
    ];
    for (const response of refused) {
      expect(response.status()).toBe(500);
      expect((await response.json()).error).toMatchObject({
        name: "AuthorizationError",
        message: "Access denied: workflow:run: Workflow caller is not allowed",
      });
    }
    expect(await library.rows(id)).toEqual(before);
    expect(await library.events(id, "fileHardDeleted")).toEqual([]);

    expect(await library.remove(id, true)).toMatchObject({ deletedFileId: id, userErrors: [] });
    // The receipt names the workflow that removed the file.
    const [receipt] = await library.db(
      "SELECT workflow_id FROM media.deletion_receipt WHERE file_id=$1 AND generation=$2",
      [fileId(id), generation],
    );
    expect(
      await query(
        endpoints.databases.zaytra_dbos,
        `SELECT status,attributes->>'zaytraOperation' AS operation FROM dbos.workflow_status
         WHERE workflow_uuid=$1`,
        [receipt.workflow_id],
      ),
    ).toEqual([{ status: "SUCCESS", operation: "media.fileHardDelete" }]);
    await finishedWorkflows(
      endpoints.databases.zaytra_dbos,
      library.owner,
      "media.fileHardDelete",
      "media.fileDeleteCleanup",
    );
  },
);
