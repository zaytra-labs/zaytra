import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { print } from "graphql";
import sharp from "sharp";
import {
  FileProvider,
  LibraryFileCreateDocument,
  MediaProcessingStatus,
  MediaType,
  MigrationFileDocument,
  MigrationUploadDocument,
  ProfileAvatarUploadDocument,
  type FileCreateExternalInput,
} from "../../../../../codegen/graphql.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import {
  fileId,
  image,
  mediaLibrary,
  objectKey,
  sendUpload,
} from "../../../../../fixtures/media.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { session } from "../../../../../fixtures/session.js";
import { mediaStorage, storageReady } from "../../../../../fixtures/storage.js";
import { expect, recordGraphqlExecution, zaytraTest } from "../../../../../fixtures/testing.js";
import { finishedWorkflows } from "../../../../../fixtures/workflows.js";

zaytraTest(
  {
    sc: "SC-u4p8",
    surfaces: ["Mutation.fileCreate", "Query.file"],
    aspects: ["happy-path", "tenant-isolation"],
    title: "Media: JPEG via gateway is stored in S3; foreign tenant cannot see the file",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const outsider = await session(request, endpoints);
    const s3 = await mediaStorage();
    await storageReady(
      endpoints.databases.business,
      decodeGlobalIdByType(owner.organizationId, GlobalIdEntity.Organization),
    );
    const bytes = await sharp({
      create: { width: 2, height: 2, channels: 3, background: "#ff6600" },
    })
      .jpeg()
      .toBuffer();
    const response = await request.post(`${endpoints.gateway}/graphql`, {
      headers: { ...owner.headers, "apollo-require-preflight": "true" },
      multipart: {
        operations: JSON.stringify({
          query: print(MigrationUploadDocument),
          variables: { input: { upload: { file: null, altText: "Migration" } } },
        }),
        map: JSON.stringify({ "0": ["variables.input.upload.file"] }),
        "0": { name: "migration.jpg", mimeType: "image/jpeg", buffer: bytes },
      },
    });
    expect(response.status(), await response.text()).toBe(200);
    const body = await response.json();
    recordGraphqlExecution({
      document: MigrationUploadDocument,
      httpStatus: response.status(),
      body,
    });
    expect(body.errors).toBeUndefined();
    const result = body.data.fileCreate;
    expect(result.userErrors).toEqual([]);
    expect(result.file).toMatchObject({
      mimeType: "image/jpeg",
      originalName: "migration.jpg",
      sizeBytes: String(bytes.length),
    });
    const url = new URL(result.file.originUrl);
    const key = decodeURIComponent(url.pathname.replace(/^\/media\//, ""));
    try {
      const object = await s3.getObject("media", key);
      const chunks: Buffer[] = [];
      for await (const chunk of object) {
        chunks.push(Buffer.from(chunk));
      }
      expect(Buffer.concat(chunks)).toEqual(bytes);
      const visible = await graphql(
        request,
        endpoints.gateway,
        MigrationFileDocument,
        { id: result.file.id },
        owner.headers,
      );
      expect(visible.file).toEqual(result.file);
      const hidden = await graphql(
        request,
        endpoints.gateway,
        MigrationFileDocument,
        { id: result.file.id },
        outsider.headers,
      );
      expect(hidden.file).toBeNull();
    } finally {
      await s3.removeObject("media", key);
    }
  },
);

const surface = "Mutation.fileCreate";
type Library = Awaited<ReturnType<typeof mediaLibrary>>;

/** Forget the library of a project, as if nothing had ever opened it. */
async function closeLibrary({ db, projectId }: Library) {
  await db("DELETE FROM media.asset_group_provision WHERE owner_id=$1", [projectId]);
  await db("DELETE FROM media.asset_groups WHERE owner_id=$1", [projectId]);
}
const groupsOf = ({ db, organizationId, projectId, userId }: Library) =>
  db(
    `SELECT id,owner_type,owner_id,organization_id FROM media.asset_groups
     WHERE organization_id=$1 OR owner_id=ANY($2)`,
    [organizationId, [projectId, userId]],
  );
/** Everything that a creation or an import would leave in the project. */
const traces = async ({ db, projectId }: Library) => {
  const [row] = await db(
    `SELECT
      (SELECT count(*)::int FROM media.files f JOIN media.asset_groups g ON g.id=f.asset_group_id
        WHERE g.owner_id=$1) AS files,
      (SELECT count(*)::int FROM media.external_media e JOIN media.asset_groups g
        ON g.id=e.asset_group_id WHERE g.owner_id=$1) AS external,
      (SELECT count(*)::int FROM media.upload_attempt a JOIN media.asset_groups g
        ON g.id=a.asset_group_id WHERE g.owner_id=$1) AS uploads,
      (SELECT count(*)::int FROM media.url_upload_job j WHERE j.project_id::text=$1) AS imports,
      (SELECT count(*)::int FROM public.domain_events
        WHERE event_type='fileCreated' AND payload->>'projectId'=$1) AS events`,
    [projectId],
  );
  return row;
};
const nothing = { files: 0, external: 0, uploads: 0, imports: 0, events: 0 };

zaytraTest(
  {
    sc: "SC-gq40",
    surface,
    aspect: "validation",
    title: "a creation needs exactly one source and starts nothing without it",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const { headers, suffix } = library.owner;
    const refusal = {
      file: null,
      userErrors: [{ code: "INVALID_OPERATION", field: ["input"] }],
    };
    for (const input of [{}, { upload: null }, { external: null }]) {
      const { fileCreate } = await graphql(
        request,
        endpoints.gateway,
        LibraryFileCreateDocument,
        { input },
        headers,
      );
      expect(fileCreate, JSON.stringify(input)).toEqual(refusal);
    }
    const external = {
      provider: FileProvider.Url,
      externalId: suffix,
      url: `https://assets.invalid/${suffix}`,
    };
    const both = await sendUpload(
      request,
      endpoints.gateway,
      LibraryFileCreateDocument,
      { input: { external, upload: { file: null } } },
      "variables.input.upload.file",
      { name: "both.png", mimeType: "image/png", buffer: await image("#010203") },
      headers,
    );
    expect(both.body).toEqual({ data: { fileCreate: refusal } });
    expect(await traces(library)).toEqual(nothing);
  },
);

zaytraTest(
  {
    sc: "SC-gq41",
    surfaces: [surface, "Query.files", "Query.file", "Mutation.profileAvatarUpload"],
    aspect: "happy-path",
    title: "a new project shows its first upload without an avatar or a private document",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const s3 = await mediaStorage();
    const { id, key, file } = await library.upload("#0a0b0c", "first.png");
    const keys = [key];
    try {
      const avatar = await sendUpload(
        request,
        endpoints.gateway,
        ProfileAvatarUploadDocument,
        { input: { file: null } },
        "variables.input.file",
        { name: "avatar.png", mimeType: "image/png", buffer: await image("#0c0b0a") },
        library.owner.headers,
      );
      const payload = avatar.body.data!.profileAvatarUpload;
      expect(payload.userErrors).toEqual([]);
      keys.push(objectKey(payload.file!.originUrl!));
      const [document] = await library.db(
        `INSERT INTO media.files(id,asset_group_id,provider,origin,access,private_owner)
         SELECT gen_random_uuid(),asset_group_id,'S3','GENERATED','PRIVATE','app'
         FROM media.files WHERE id=$1 RETURNING id`,
        [fileId(id)],
      );
      await library.db("INSERT INTO media.file_deletion_states(file_id) VALUES($1)", [document.id]);

      const page = await library.list();
      expect(page.totalCount).toBe(1);
      expect(page.nodes).toMatchObject([{ id, originalName: "first.png" }]);
      expect(await library.read(id)).toEqual(file);
      expect((await request.get(file.originUrl!)).status()).toBe(200);
    } finally {
      await s3.removeObjects("media", keys);
    }
  },
);

zaytraTest(
  {
    sc: ["SC-fx1b", "SC-fx3p", "SC-fx6s", "SC-fx6t", "SC-fx5u"],
    surface,
    workflow: "media.fileCreateExternal",
    aspect: "happy-path",
    title: "the first external file opens the library of the project and is recorded once",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const { projectId, organizationId, userId, owner } = library;
    await closeLibrary(library);
    const others = await groupsOf(library);
    const url = `https://assets.invalid/${owner.suffix}`;
    const created = await library.register({ externalId: "minimal", url });

    expect(created.userErrors).toEqual([]);
    const id = created.file!.id;
    expect(created.file).toMatchObject({
      provider: FileProvider.Url,
      url,
      originUrl: url,
      sourceUrl: url,
      mimeType: "application/octet-stream",
      sizeBytes: "0",
      originalName: null,
      altText: null,
      dimensions: null,
      durationMs: null,
      isProcessed: true,
      processingStatus: MediaProcessingStatus.Ready,
      deletionState: "ACTIVE",
      deletedAt: null,
      externalData: { externalId: "minimal" },
    });
    const groups = await groupsOf(library);
    expect(groups).toHaveLength(others.length + 1);
    const opened = groups.filter((group) => !others.some((other) => other.id === group.id));
    expect(opened).toMatchObject([
      { owner_type: "project", owner_id: projectId, organization_id: organizationId },
    ]);
    const rows = await library.rows(id);
    expect(rows).toMatchObject({
      file: { asset_group_id: opened[0].id },
      external: { asset_group_id: opened[0].id },
      state: { deletion_state: "ACTIVE" },
    });
    const events = await library.events(id, "fileCreated");
    expect(events).toMatchObject([
      {
        scope_id: organizationId,
        user_id: userId,
        subject_id: fileId(id),
        actor_type: "user",
        actor_id: userId,
        emit_key: `file:${fileId(id)}`,
        payload: { fileId: fileId(id), projectId },
      },
    ]);
    expect(await library.audits(id, "fileCreated")).toMatchObject([
      {
        command: "fileCreateExternal",
        action: "CREATE",
        operations: [{ position: 0, type: "fileCreateExternal", action: "CREATE" }],
      },
    ]);

    // The same external ID finds the file and keeps its data.
    const found = await library.register({
      externalId: "minimal",
      url: url + "/other",
      originalName: "Other",
    });
    expect(found).toEqual({ file: created.file, userErrors: [] });
    expect(await library.rows(id)).toEqual(rows);
    // Only a new file has a creation event.
    expect(await library.events(id, "fileCreated")).toEqual(events);
    await finishedWorkflows(endpoints.databases.zaytra_dbos, owner, "media.fileCreateExternal");
  },
);

zaytraTest(
  {
    sc: "SC-fx1c",
    surface,
    aspects: ["auth-forbidden", "tenant-isolation"],
    title: "a member without the permission and a stranger cannot open or fill the library",
  },
  async ({ request, endpoints }) => {
    const { owner, project, invite } = await membership(request, endpoints);
    const viewer = await memberSession(request, endpoints);
    const stranger = await memberSession(request, endpoints);
    await invite(viewer.user.email, (await project()).domain, "viewer");
    const library = await mediaLibrary(request, endpoints, owner);
    await closeLibrary(library);
    const groups = await groupsOf(library);
    const send = (account: typeof viewer) =>
      graphqlResponse(
        request,
        endpoints.gateway,
        LibraryFileCreateDocument,
        {
          input: {
            external: {
              provider: FileProvider.Url,
              externalId: "denied",
              url: "https://assets.invalid/denied",
            },
          },
        },
        { ...owner.headers, authorization: account.headers.authorization },
      );
    const denied = await send(viewer);
    expect(denied.body?.data?.fileCreate ?? null).toBeNull();
    expect(denied.body?.errors).toMatchObject([{ extensions: { code: "FORBIDDEN" } }]);
    const foreign = await send(stranger);
    expect(foreign.status).toBe(403);
    expect(foreign.body).toMatchObject({
      data: null,
      errors: [{ extensions: { code: "ADMIN_CONTEXT_SCOPE_INVALID" } }],
    });
    expect(await groupsOf(library)).toEqual(groups);
    expect(await traces(library)).toEqual(nothing);
  },
);

zaytraTest(
  {
    sc: ["SC-fx2w", "SC-fx7j", "SC-fx4h", "SC-fx4g"],
    surface,
    aspects: ["happy-path", "tenant-isolation"],
    title: "provider media keeps its metadata and its identity of provider, ID and project",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const outsider = await mediaLibrary(request, endpoints);
    // Eleven digits are a valid ID of both providers.
    const externalId = "76543210987";
    const url = `https://www.youtube.com/watch?v=${externalId}`;
    const thumbnail = `https://i.ytimg.com/vi/${externalId}/`;
    const providerMeta = { madeForKids: false, category: { id: 27, name: "Education" } };
    const input: FileCreateExternalInput = {
      provider: FileProvider.Youtube,
      externalId,
      url,
      thumbnailUrl: thumbnail.padEnd(2048, "a"),
      originalName: "n".repeat(255),
      altText: "t".repeat(255),
      width: 1920,
      height: 1080,
      durationMs: 212000,
      providerMeta,
    };
    const youtube = await library.external(input);
    expect(await library.read(youtube)).toMatchObject({
      provider: FileProvider.Youtube,
      mediaType: MediaType.ExternalVideo,
      mimeType: "video/mp4",
      url,
      originalName: input.originalName,
      altText: input.altText,
      dimensions: { width: 1920, height: 1080 },
      durationMs: 212000,
      externalData: {
        externalId,
        providerMeta: { ...providerMeta, thumbnailUrl: input.thumbnailUrl },
      },
    });

    const vimeo = await library.external({
      provider: FileProvider.Vimeo,
      externalId,
      url: `https://vimeo.com/${externalId}`,
    });
    expect(vimeo).not.toBe(youtube);
    // The lookup of an existing file takes the provider into account in both directions.
    expect(await library.external(input)).toBe(youtube);
    expect((await library.list()).totalCount).toBe(2);

    const foreign = await outsider.external({ ...input, originalName: "Another project" });
    expect(foreign).not.toBe(youtube);
    expect((await outsider.list()).nodes).toMatchObject([
      { id: foreign, originalName: "Another project" },
    ]);
    expect(await library.read(foreign)).toBeNull();
    expect((await library.read(youtube))?.originalName).toBe(input.originalName);
  },
);

zaytraTest(
  {
    sc: ["SC-fx2x", "SC-fx2y", "SC-fx2z", "SC-fx7k"],
    surface,
    aspect: "validation",
    title: "an unsupported provider, address, size or metadata names its field and creates nothing",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    await closeLibrary(library);
    const groups = await groupsOf(library);
    for (const provider of [FileProvider.S3, FileProvider.Local]) {
      expect(await library.register({ provider })).toEqual({
        file: null,
        userErrors: [{ code: "INVALID_PROVIDER", field: ["input", "external", "provider"] }],
      });
    }
    const video = {
      provider: FileProvider.Youtube,
      externalId: "dQw4w9WgXcQ",
      url: "https://youtu.be/dQw4w9WgXcQ",
    };
    const refusals: [Partial<FileCreateExternalInput>, string, string[]][] = [
      [{ url: "ftp://assets.invalid/file" }, "INVALID_URL", ["url"]],
      [{ url: "https://user:pass@assets.invalid/file" }, "INVALID_URL", ["url"]],
      [{ thumbnailUrl: "/poster.png" }, "INVALID_URL", ["thumbnailUrl"]],
      [{ ...video, url: "https://video.invalid/dQw4w9WgXcQ" }, "INVALID_URL", ["url"]],
      [{ ...video, externalId: "another" }, "EXTERNAL_ID_MISMATCH", ["externalId"]],
      [{ width: 10 }, "INCOMPLETE_DIMENSIONS", ["height"]],
      [{ height: 10 }, "INCOMPLETE_DIMENSIONS", ["width"]],
      [{ providerMeta: { access_token: "secret" } }, "INVALID_PROVIDER_META", ["providerMeta"]],
      [
        { providerMeta: { externalId: "another" } },
        "CONFLICTING_PROVIDER_METADATA",
        ["providerMeta", "externalId"],
      ],
    ];
    for (const [input, code, field] of refusals) {
      expect(await library.register(input), JSON.stringify(input)).toEqual({
        file: null,
        userErrors: [{ code, field: ["input", "external", ...field] }],
      });
    }
    for (const field of ["width", "height", "durationMs"] as const) {
      const size = { width: 10, height: 10, durationMs: 10 };
      for (const value of [0, -1]) {
        const refused = await library.register({ ...size, [field]: value });
        expect(refused).toMatchObject({
          file: null,
          userErrors: [{ field: ["input", "external", field] }],
        });
      }
      // The type of the field already refuses a fraction.
      const { body } = await graphqlResponse(
        request,
        endpoints.gateway,
        LibraryFileCreateDocument,
        {
          input: {
            external: {
              provider: FileProvider.Url,
              externalId: "fraction",
              url: "https://assets.invalid/fraction",
              ...size,
              [field]: 1.5,
            },
          },
        },
        library.owner.headers,
      );
      expect(body?.data ?? null).toBeNull();
      expect(JSON.stringify(body?.errors)).toContain(field);
    }
    expect(await groupsOf(library)).toEqual(groups);
    expect(await traces(library)).toEqual(nothing);
  },
);
