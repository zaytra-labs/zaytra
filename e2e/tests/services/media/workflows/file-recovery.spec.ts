import { test } from "../../../../fixtures/api.js";
import { blockedBy, holdLock } from "../../../../fixtures/broker.js";
import { connectDatabase } from "../../../../fixtures/database.js";
import { fileId, inWindow, mediaLibrary } from "../../../../fixtures/media.js";
import { mediaStorage } from "../../../../fixtures/storage.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";
import { finishedWorkflows } from "../../../../fixtures/workflows.js";

type Library = Awaited<ReturnType<typeof mediaLibrary>>;

/**
 * Sends a command while Events cannot accept a publication about the subject, and kills the worker
 * there. Afterwards Events accepts again, and the client repeats the command that got no answer.
 */
async function repeatAfterCrash<T>(
  request: Parameters<typeof mediaLibrary>[0],
  database: string,
  { organizationId }: Library,
  subject: { type: string; id: string },
  command: () => Promise<T>,
  committed: () => Promise<void>,
): Promise<T> {
  expect(process.env.E2E_CONTROL_URL).toBeTruthy();
  const gate = await connectDatabase(database);
  let answered = false;
  let first: Promise<unknown>;
  try {
    await holdLock(
      gate,
      JSON.stringify([
        "domain_events_sequence:v1",
        "organization",
        organizationId,
        subject.type,
        subject.id,
      ]),
    );
    first = inWindow(0, command).then(
      () => (answered = true),
      () => undefined,
    );
    await blockedBy(database, gate);
    await committed();
    expect(answered, "no success before the event is accepted").toBe(false);
    const restart = await request.post(`${process.env.E2E_CONTROL_URL}/restart-worker`, {
      headers: { authorization: `Bearer ${process.env.E2E_CONTROL_TOKEN}` },
      timeout: 45_000,
    });
    expect(restart.status(), await restart.text()).toBe(200);
  } finally {
    await gate.end();
  }
  await first;
  let result: T;
  await expect(async () => {
    result = await inWindow(0, command);
  }).toPass({ timeout: 60_000 });
  return result!;
}

zaytraTest(
  {
    sc: ["SC-fd0q", "SC-md88"],
    surface: "Mutation.fileDelete",
    workflow: "media.fileHardDelete",
    aspect: "recovery",
    title: "a permanent deletion without its event resumes with the event and not with the storage",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(180_000);
    const library = await mediaLibrary(request, endpoints);
    const s3 = await mediaStorage();
    const { id, key, buffer } = await library.upload("#445566");
    const receipts = () =>
      library.db(
        "SELECT organization_id,accepted_at IS NOT NULL AS accepted FROM media.deletion_receipt WHERE file_id=$1",
        [fileId(id)],
      );
    const { organizationId } = library;
    try {
      const deleted = await repeatAfterCrash(
        request,
        endpoints.databases.business,
        library,
        { type: "file", id: fileId(id) },
        () => library.remove(id, true),
        async () => {
          expect((await library.rows(id)).file).toBeNull();
          await expect(s3.statObject("media", key)).rejects.toThrow();
          expect(await receipts()).toEqual([{ organization_id: organizationId, accepted: false }]);
          expect(await library.events(id, "fileHardDeleted")).toEqual([]);
          // A second storage call would remove this object.
          await s3.putObject("media", key, buffer);
        },
      );
      expect(deleted).toMatchObject({ deletedFileId: id, userErrors: [] });
      expect(await library.events(id, "fileHardDeleted")).toHaveLength(1);
      expect(await receipts()).toEqual([{ organization_id: organizationId, accepted: true }]);
      await finishedWorkflows(endpoints.databases.zaytra_dbos, library.owner, "media.fileHardDelete");
      expect((await s3.statObject("media", key)).size).toBe(buffer.length);
      expect(await inWindow(0, () => library.remove(id, true))).toEqual(deleted);
      expect(await library.events(id, "fileHardDeleted")).toHaveLength(1);
    } finally {
      await s3.removeObject("media", key);
    }
  },
);

zaytraTest(
  {
    sc: "SC-fuc9",
    surface: "Mutation.fileUpdate",
    workflow: "media.fileUpdate",
    aspect: "recovery",
    title: "a repeated update publishes the applied position without applying it again",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(180_000);
    const library = await mediaLibrary(request, endpoints);
    const id = await library.external();
    const updated = await repeatAfterCrash(
      request,
      endpoints.databases.business,
      library,
      { type: "File", id: fileId(id) },
      () => library.update(id, { fields: { altText: "Applied once" } }),
      async () => {
        expect((await library.rows(id)).file.alt_text).toBe("Applied once");
        expect(await library.events(id, "fileUpdated")).toEqual([]);
        // A second application would overwrite this later value.
        await library.db("UPDATE media.files SET alt_text='Later' WHERE id=$1", [fileId(id)]);
      },
    );
    expect(updated).toMatchObject({
      userErrors: [],
      operationResults: [{ type: "FIELDS", applied: true, errors: [] }],
    });
    expect((await library.rows(id)).file.alt_text).toBe("Later");
    expect(await library.events(id, "fileUpdated")).toHaveLength(1);
    const audits = await library.audits(id, "fileUpdated");
    expect(audits).toMatchObject([{ operations: [{ position: 0, action: "UPDATE" }] }]);
    await finishedWorkflows(endpoints.databases.zaytra_dbos, library.owner, "media.fileUpdate");
  },
);
