import { randomUUID } from "node:crypto";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import {
  FileLifecycleAction,
  FileOperationType,
  MediaProcessingStatus,
  MediaSourceOperationAction,
  MediaType,
  type FileUpdateInput,
} from "../../../../../codegen/graphql.js";
import { test } from "../../../../../fixtures/api.js";
import {
  fileId,
  imageServer,
  inWindow,
  mediaLibrary,
  objectKey,
} from "../../../../../fixtures/media.js";
import { mediaStorage } from "../../../../../fixtures/storage.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

const surface = "Mutation.fileUpdate";
const restore = { action: FileLifecycleAction.Restore };
const link = (sourceFileId: string, kind = "video", sortOrder?: number) => ({
  action: MediaSourceOperationAction.Create,
  sourceFileId,
  values: { kind, format: "mp4", sortOrder },
});
const unlink = (sourceFileId: string) => ({
  action: MediaSourceOperationAction.Delete,
  sourceFileId,
});

zaytraTest(
  {
    sc: ["SC-fu1b", "SC-fu1c", "SC-fu3p", "SC-fu5u"],
    surface,
    aspects: ["happy-path", "tenant-isolation"],
    title: "a partial change reaches only the file of the selected project",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const outsider = await mediaLibrary(request, endpoints);
    const own = await library.external({ originalName: "poster", altText: "Before" });
    const foreign = await outsider.external({ originalName: "poster", altText: "Before" });
    const before = await library.rows(own);
    const foreignBefore = await outsider.rows(foreign);

    const updated = await library.update(own, { fields: { altText: "  After  " } });
    expect(updated.userErrors).toEqual([]);
    expect(updated.operationResults).toMatchObject([
      { type: FileOperationType.Fields, applied: true, entityId: own, errors: [] },
    ]);
    expect(updated.file).toMatchObject({ id: own, altText: "After", originalName: "poster" });
    const after = await library.rows(own);
    expect(after).toEqual({
      ...before,
      file: { ...before.file, alt_text: "After", updated_at: after.file.updated_at },
    });

    const missing = encodeGlobalIdByType(randomUUID(), GlobalIdEntity.File);
    const batch: FileUpdateInput = {
      fields: { altText: "Taken over" },
      lifecycle: restore,
      sources: [link(own)],
    };
    for (const id of [foreign, missing]) {
      expect(await library.update(id, batch)).toEqual({
        file: null,
        operationResults: [],
        userErrors: [{ code: "NOT_FOUND", field: ["fileId"] }],
      });
      expect(await library.events(id, "fileUpdated")).toEqual([]);
    }
    expect(await outsider.rows(foreign)).toEqual(foreignBefore);
  },
);

zaytraTest(
  {
    sc: ["SC-fu2w", "SC-fu2x"],
    surface,
    aspect: "validation",
    title: "an empty or malformed batch is refused as a whole",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const id = await library.external({ altText: "Before" });
    const source = await library.external();
    const before = await library.rows(id);
    const { Create, Update } = MediaSourceOperationAction;
    const fields = { altText: "After" };
    const refused: [FileUpdateInput, string, string[]][] = [
      [{}, "EMPTY_OPERATIONS", ["operations"]],
      [{ fields: {} }, "INVALID_OPERATION", ["operations", "fields"]],
      [{ sources: [] }, "EMPTY_OPERATION_LIST", ["operations", "sources"]],
      ...[undefined, { kind: "video" }, { format: "mp4" }].map(
        (values): [FileUpdateInput, string, string[]] => [
          { fields, sources: [{ action: Create, sourceFileId: source, values }] },
          "INVALID_OPERATION",
          ["operations", "sources", "0"],
        ],
      ),
      [
        { fields, sources: [{ action: Update, sourceFileId: source, values: {} }] },
        "INVALID_OPERATION",
        ["operations", "sources", "0"],
      ],
      [
        { fields, sources: [link(library.owner.project.id)] },
        "INVALID_ID",
        ["operations", "sources", "0", "sourceFileId"],
      ],
    ];
    for (const [operations, code, field] of refused) {
      const result = await library.update(id, operations);
      expect(result, JSON.stringify(operations)).toMatchObject({
        file: null,
        operationResults: [],
        userErrors: [{ code }],
      });
      expect(result.userErrors[0]!.field!.slice(0, field.length)).toEqual(field);
    }
    expect(await library.update(library.owner.project.id, { fields })).toEqual({
      file: null,
      operationResults: [],
      userErrors: [{ code: "INVALID_ID", field: ["fileId"] }],
    });
    expect(await library.rows(id)).toEqual(before);
    expect(await library.events(id, "fileUpdated")).toEqual([]);
  },
);

zaytraTest(
  {
    sc: ["SC-fu4f", "SC-fu5w", "SC-fu5x"],
    surface,
    aspect: "validation",
    title:
      "fields refuse a file in the trash or under deletion and keep their place before restore",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const id = await library.external({ altText: "Before" });
    await library.trash(id);
    const trashed = await library.rows(id);
    const refusal = (code: string) => ({
      type: FileOperationType.Fields,
      applied: false,
      errors: [{ code, field: ["operations", "fields", "id"] }],
    });

    const alone = await library.update(id, { fields: { altText: "In the trash" } });
    expect(alone.operationResults).toMatchObject([refusal("NOT_FOUND")]);
    expect(await library.rows(id)).toEqual(trashed);

    const ordered = await library.update(id, {
      fields: { altText: "Before restore" },
      lifecycle: restore,
    });
    expect(ordered.operationResults).toMatchObject([
      refusal("NOT_FOUND"),
      { type: FileOperationType.Lifecycle, applied: true, errors: [] },
    ]);
    expect(ordered.file).toMatchObject({ id, altText: "Before", deletionState: "ACTIVE" });

    await library.db("UPDATE media.files SET deleted_at=now() WHERE id=$1", [fileId(id)]);
    await library.startDeleting(id);
    const deleting = await library.rows(id);
    const during = await library.update(id, { fields: { altText: "During deletion" } });
    expect(during.operationResults).toMatchObject([refusal("FILE_BEING_DELETED")]);
    expect(await library.rows(id)).toEqual(deleting);
  },
);

zaytraTest(
  {
    sc: ["SC-fu4g", "SC-fu9e", "SC-fu9f"],
    surface,
    aspect: "validation",
    title: "a refused position keeps the applied ones, and only they reach the event and the audit",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const id = await library.external({ altText: "Before" });
    const source = await library.external();
    const selfReference = {
      code: "SELF_REFERENCE",
      field: ["operations", "sources", "0", "sourceFileId"],
    };

    const failed = await library.update(id, {
      lifecycle: restore,
      sources: [link(id)],
    });
    const invalidState = { code: "INVALID_STATE", field: ["operations", "lifecycle"] };
    expect(failed.file?.id).toBe(id);
    expect(failed.operationResults).toMatchObject([
      { type: FileOperationType.Lifecycle, applied: false, errors: [invalidState] },
      { type: FileOperationType.Source, applied: false, errors: [selfReference] },
    ]);
    expect(failed.userErrors).toEqual([invalidState, selfReference]);
    expect(await library.events(id, "fileUpdated")).toEqual([]);

    const partial = await library.update(id, {
      fields: { altText: "After" },
      sources: [link(id)],
    });
    expect(partial.file).toMatchObject({ id, altText: "After", sources: [] });
    expect(partial.operationResults).toMatchObject([
      { type: FileOperationType.Fields, applied: true, errors: [] },
      { type: FileOperationType.Source, applied: false, errors: [selfReference] },
    ]);
    expect(partial.userErrors).toEqual([selfReference]);
    const events = await library.events(id, "fileUpdated");
    expect(events).toMatchObject([
      {
        scope_id: library.organizationId,
        subject_id: fileId(id),
        actor_type: "user",
        actor_id: library.userId,
        payload: {
          fileId: fileId(id),
          projectId: library.projectId,
          changedOperationTypes: ["fields"],
        },
      },
    ]);
    const audits = await library.audits(id, "fileUpdated");
    expect(audits).toHaveLength(1);
    expect(audits[0].operations).toMatchObject([
      { position: 0, type: "fields", changes: [{ path: "fields.altText" }] },
    ]);

    const middle = await library.update(id, {
      fields: { altText: "Third" },
      sources: [link(id), link(source)],
    });
    expect(middle.operationResults.map(({ applied }) => applied)).toEqual([true, false, true]);
    expect(middle.file).toMatchObject({
      altText: "Third",
      sources: [{ sourceFile: { id: source } }],
    });
    // Every applied position is a fact of its own.
    const [, ...facts] = await library.audits(id, "fileUpdated");
    expect(facts.map(({ operations }) => operations)).toMatchObject([
      [{ position: 0 }],
      [{ position: 2 }],
    ]);
  },
);

zaytraTest(
  {
    sc: ["SC-fu0n", "SC-fu0p", "SC-mu47"],
    surface,
    aspect: "validation",
    title: "metadata is cleared explicitly, refused when unsafe and compared by value",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const id = await library.external(
      { altText: "Before" },
      { meta: { camera: { lens: "50mm", iso: 100 }, rating: 5 } },
    );
    const stored = await library.rows(id);
    expect(await library.events(id, "fileUpdated")).toHaveLength(1);

    const reordered = await library.update(id, {
      fields: { meta: { rating: 5, camera: { iso: 100, lens: "50mm" } } },
    });
    expect(reordered.userErrors).toEqual([]);
    expect(await library.rows(id)).toEqual(stored);
    expect(await library.events(id, "fileUpdated")).toHaveLength(1);

    const refused = [
      { accessToken: "value" },
      { nested: { password: "value" } },
      { large: "x".repeat(65 * 1024) },
      ["array"],
    ];
    for (const meta of refused) {
      const result = await library.update(id, { fields: { altText: "After", meta } });
      expect(result.operationResults).toMatchObject([{ applied: false }]);
      if (!Array.isArray(meta)) {
        expect(result.userErrors).toEqual([
          { code: "INVALID_META", field: ["operations", "fields", "meta"] },
        ]);
      }
    }
    expect(await library.rows(id)).toEqual(stored);

    const cleared = await library.update(id, { fields: { meta: null } });
    expect(cleared.userErrors).toEqual([]);
    expect(cleared.file).toMatchObject({ meta: null, altText: "Before" });
    const after = await library.rows(id);
    expect(after).toEqual({
      ...stored,
      file: { ...stored.file, meta: null, updated_at: after.file.updated_at },
    });
  },
);

zaytraTest(
  {
    sc: ["SC-fu6s", "SC-fu6t", "SC-fu0s"],
    surface,
    aspect: "validation",
    title: "a preview is an active image of the project and never leads back to its file",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const outsider = await mediaLibrary(request, endpoints);
    const imageType = { mediaType: MediaType.Image };
    const video = await library.external({}, { mediaType: MediaType.Video });
    const poster = await library.external({}, imageType);
    const thumbnail = await library.external({}, imageType);
    const trashed = await library.external({}, imageType);
    await library.trash(trashed);
    const foreign = await outsider.external({}, imageType);

    const linked = await library.update(video, { fields: { previewFileId: poster } });
    expect(linked.userErrors).toEqual([]);
    expect((await library.read(video))?.previewFile).toEqual({ id: poster });

    const refuse = async (id: string, previewFileId: string, code: string) => {
      const before = await library.rows(id);
      const result = await library.update(id, { fields: { altText: code, previewFileId } });
      expect(result.operationResults).toMatchObject([{ applied: false }]);
      expect(result.userErrors).toEqual([
        { code, field: ["operations", "fields", "previewFileId"] },
      ]);
      expect(await library.rows(id)).toEqual(before);
    };
    await refuse(video, video, "SELF_REFERENCE");
    for (const other of [trashed, foreign]) {
      await refuse(video, other, "INVALID_PREVIEW");
    }
    // poster -> thumbnail exists, so thumbnail -> poster closes a cycle, also through video.
    expect(
      (await library.update(poster, { fields: { previewFileId: thumbnail } })).userErrors,
    ).toEqual([]);
    await refuse(thumbnail, poster, "CYCLIC_MEDIA_REFERENCE");
    await refuse(thumbnail, video, "CYCLIC_MEDIA_REFERENCE");
    expect((await library.read(video))?.previewFile).toEqual({ id: poster });
    expect((await library.read(poster))?.previewFile).toEqual({ id: thumbnail });
  },
);

zaytraTest(
  {
    sc: ["SC-fu6u", "SC-fu6w", "SC-fu0j", "SC-fu0k"],
    surface,
    aspect: "validation",
    title: "processing follows its state machine and READY is terminal",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const id = await library.external({ altText: "Before" });
    // An external file is ready at once, so take it back to the state after a failed attempt.
    await library.db(
      `UPDATE media.files SET processing_status='FAILED',processing_error='Decoder failed',
        processed_at=NULL WHERE id=$1`,
      [fileId(id)],
    );
    const { Pending, Processing, Ready } = MediaProcessingStatus;
    const refuse = async (
      fields: { processingStatus?: MediaProcessingStatus; processingError?: string },
      code: string,
      field: string,
    ) => {
      const before = await library.rows(id);
      const result = await library.update(id, { fields });
      expect(result.operationResults).toMatchObject([{ applied: false }]);
      expect(result.userErrors).toEqual([{ code, field: ["operations", "fields", field] }]);
      expect(await library.rows(id)).toEqual(before);
    };

    await refuse(
      { processingStatus: Processing, processingError: "Late error" },
      "INVALID_PROCESSING_STATE",
      "processingError",
    );
    const processing = await library.update(id, { fields: { processingStatus: Processing } });
    expect(processing.file).toMatchObject({
      processingStatus: Processing,
      processingError: null,
      processedAt: null,
      isProcessed: false,
    });
    await refuse({ processingError: "Late error" }, "INVALID_PROCESSING_STATE", "processingError");
    await library.db("UPDATE media.files SET processing_error='Old error' WHERE id=$1", [
      fileId(id),
    ]);
    const ready = await library.update(id, { fields: { processingStatus: Ready } });
    expect(ready.userErrors).toEqual([]);
    expect(ready.file).toMatchObject({
      processingStatus: Ready,
      processingError: null,
      isProcessed: true,
      processedAt: expect.any(String),
    });

    const stored = await library.rows(id);
    const events = (await library.events(id, "fileUpdated")).length;
    // The unchanged alternative text makes this a command of its own instead of a retry.
    const repeated = await library.update(id, {
      fields: { processingStatus: Ready, altText: "Before" },
    });
    expect(repeated.operationResults).toMatchObject([{ applied: true, errors: [] }]);
    expect(repeated.file?.processedAt).toBe(ready.file?.processedAt);
    expect(await library.rows(id)).toEqual(stored);
    await refuse(
      { processingStatus: Pending },
      "INVALID_PROCESSING_TRANSITION",
      "processingStatus",
    );
    expect(await library.events(id, "fileUpdated")).toHaveLength(events);
  },
);

zaytraTest(
  {
    sc: ["SC-fu8n", "SC-fu8p", "SC-fu8q", "SC-fu8r"],
    surface,
    aspects: ["happy-path", "tenant-isolation"],
    title: "prepared sources stay in the project and in their own slot",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const outsider = await mediaLibrary(request, endpoints);
    const media = await library.external();
    const [first, second] = [await library.external(), await library.external()];
    const foreign = await outsider.external();
    const position = (key: string) => ["operations", "sources", "0", key];

    const created = await library.update(media, {
      sources: [
        {
          action: MediaSourceOperationAction.Create,
          sourceFileId: first,
          values: { kind: " video ", format: "mp4" },
        },
      ],
    });
    const stored = { kind: "VIDEO", format: "MP4", sortOrder: 0, sourceFile: { id: first } };
    expect(created.operationResults).toEqual([
      expect.objectContaining({ applied: true, entityId: first, source: stored, errors: [] }),
    ]);
    expect(created.file?.sources).toEqual([stored]);

    const other = await library.update(media, { sources: [link(second, "video", 1)] });
    expect(other.userErrors).toEqual([]);
    const before = await library.rows(media);
    expect(before.sources).toHaveLength(2);
    const third = await library.external();
    const occupied = { code: "SOURCE_SLOT_OCCUPIED", field: position("sortOrder") };
    const refused: [FileUpdateInput, object][] = [
      [{ sources: [link(foreign)] }, { code: "NOT_FOUND", field: position("sourceFileId") }],
      [{ sources: [link(third, " Video", 0)] }, occupied],
      [
        {
          sources: [
            {
              action: MediaSourceOperationAction.Update,
              sourceFileId: second,
              values: { sortOrder: 0 },
            },
          ],
        },
        occupied,
      ],
      [
        { sources: [link(first, "audio", 7)] },
        { code: "ALREADY_EXISTS", field: position("sourceFileId") },
      ],
      [
        { sources: [link(third, "k".repeat(33), 7)] },
        { code: "INVALID_INPUT", field: position("kind") },
      ],
    ];
    for (const [operations, error] of refused) {
      const result = await library.update(media, operations);
      expect(result.operationResults).toMatchObject([{ applied: false, source: null }]);
      expect(result.userErrors).toEqual([error]);
      expect(await library.rows(media)).toEqual(before);
    }

    // The relation itself blocks the public command, so put the source into the trash directly.
    await library.db("UPDATE media.files SET deleted_at=now() WHERE id=$1", [fileId(first)]);
    await library.db(
      "UPDATE media.file_deletion_states SET deletion_state='SOFT_DELETED' WHERE file_id=$1",
      [fileId(first)],
    );
    const removed = await library.update(media, { sources: [unlink(first)] });
    expect(removed.operationResults).toMatchObject([
      { applied: true, entityId: first, source: null, errors: [] },
    ]);
    expect(removed.file?.sources).toMatchObject([{ sourceFile: { id: second } }]);
    // Nothing refers to the source any more, so its permanent deletion is accepted.
    expect(await library.remove(first, true)).toMatchObject({
      deletedFileId: first,
      userErrors: [],
    });
  },
);

zaytraTest(
  {
    sc: "SC-fu0t",
    surface,
    aspect: "validation",
    title: "of two opposite source relations only one is created",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const [a, b] = [await library.external(), await library.external()];
    const results = await Promise.all([
      library.update(a, { sources: [link(b)] }),
      library.update(b, { sources: [link(a)] }),
    ]);
    expect(results.filter(({ userErrors }) => userErrors.length === 0)).toHaveLength(1);
    expect(results.flatMap(({ userErrors }) => userErrors)).toEqual([
      { code: "CYCLIC_MEDIA_REFERENCE", field: ["operations", "sources", "0", "sourceFileId"] },
    ]);
    const relations = [await library.rows(a), await library.rows(b)];
    expect(relations.flatMap(({ sources }) => sources)).toHaveLength(1);
  },
);

zaytraTest(
  {
    sc: "SC-fu0w",
    surface,
    aspect: "idempotency",
    title: "a retry of an ordered batch returns the stored results without a second write",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const id = await library.external();
    const send = () => library.update(id, { fields: { altText: "After" }, sources: [link(id)] });
    const first = await inWindow(0, send);
    expect(first.operationResults.map(({ applied }) => applied)).toEqual([true, false]);
    // A repeated write would replace this value.
    await library.db("UPDATE media.files SET alt_text='Changed since' WHERE id=$1", [fileId(id)]);
    const stored = await library.rows(id);
    const retry = await inWindow(0, send);
    expect(retry.operationResults).toEqual(first.operationResults);
    expect(retry.userErrors).toEqual(first.userErrors);
    expect(await library.rows(id)).toEqual(stored);
    expect(await library.events(id, "fileUpdated")).toHaveLength(1);

    const later = await inWindow(1, send);
    expect(later.file?.altText).toBe("After");
    expect(await library.events(id, "fileUpdated")).toHaveLength(2);
  },
);

zaytraTest(
  {
    sc: "SC-mru7",
    surface,
    aspect: "validation",
    title: "restoring a file does not take the source of its newer copy",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(120000);
    const library = await mediaLibrary(request, endpoints);
    const s3 = await mediaStorage();
    const server = await imageServer("#113355");
    const load = async (requestKey: string) => {
      const { items } = await library.imported(requestKey, [server.origin + "/image.png"]);
      expect(items).toMatchObject([{ status: "SUCCEEDED" }]);
      const { id } = items[0]!.file!;
      return { id, key: objectKey((await library.read(id))!.originUrl!) };
    };
    const keys: string[] = [];
    try {
      const old = await load("first");
      keys.push(old.key);
      // An active file is reused for its source address.
      expect(await load("second")).toEqual(old);
      await library.trash(old.id);
      const current = await load("third");
      keys.push(current.key);
      expect(current.id).not.toBe(old.id);
      expect(current.key).not.toBe(old.key);

      const trashed = await library.rows(old.id);
      const result = await library.update(old.id, { lifecycle: restore });
      expect(result.operationResults).toMatchObject([
        {
          applied: false,
          errors: [{ code: "RESTORE_CONFLICT", field: ["operations", "lifecycle"] }],
        },
      ]);
      expect(await library.rows(old.id)).toEqual(trashed);
      for (const key of keys) {
        expect((await s3.statObject("media", key)).size).toBe(server.buffer.length);
      }
      expect(await library.remove(old.id, true)).toMatchObject({ deletedFileId: old.id });
      await expect(s3.statObject("media", old.key)).rejects.toMatchObject({ code: "NotFound" });
      const { originUrl } = (await library.read(current.id))!;
      const object = await request.get(originUrl!);
      expect(object.status()).toBe(200);
      expect(await object.body()).toEqual(server.buffer);
    } finally {
      server.close();
      await s3.removeObjects("media", keys);
    }
  },
);
