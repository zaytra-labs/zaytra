import { randomUUID } from "node:crypto";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import {
  FileProvider,
  FileStateScope,
  ImageContentType,
  ImageFitMode,
  LibraryFileDeliveryDocument,
  LibraryFileReadDocument,
  LibraryFilesDocument,
  MediaProcessingStatus,
  MediaSourceOperationAction,
  MediaType,
  OrganizationMemberOperationAction,
  ProjectAssignmentsDocument,
  ProjectCreateDocument,
  type ImageTransformInput,
} from "../../../../../codegen/graphql.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { fileId, mediaLibrary } from "../../../../../fixtures/media.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { mediaStorage } from "../../../../../fixtures/storage.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

const surface = "Query.file";

zaytraTest(
  {
    sc: ["SC-j6p4", "SC-v4g8", "SC-g5k1", "SC-n8e2", "SC-d1h7", "SC-f1w8"],
    surface,
    aspect: "happy-path",
    title: "a file shows its stored state and only the details of its provider",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const s3 = await mediaStorage();
    const { id, key, buffer } = await library.upload("#112233", "stored.png");
    try {
      const { file, object } = await library.rows(id);
      const stored = await library.read(id);
      expect(stored).toMatchObject({
        id,
        provider: FileProvider.S3,
        originUrl: file.url,
        mimeType: "image/png",
        ext: file.ext,
        sizeBytes: String(buffer.length),
        originalName: "stored.png",
        dimensions: { width: 4, height: 4 },
        mediaType: MediaType.Image,
        processingStatus: file.processing_status,
        isProcessed: file.is_processed,
        durationMs: null,
        altText: null,
        meta: null,
        previewFile: null,
        sources: [],
        deletedAt: null,
        deletionState: "ACTIVE",
        deletionErrorCode: null,
        externalData: null,
      });
      expect(new Date(stored!.createdAt)).toEqual(new Date(file.created_at));
      expect(stored!.s3Data).toEqual({
        bucketId: encodeGlobalIdByType(object.bucket_id, GlobalIdEntity.Bucket),
        objectKey: key,
        etag: object.etag,
        storageClass: object.storage_class,
      });
      const [bucket] = await library.db("SELECT bucket_name FROM media.buckets WHERE id=$1", [
        decodeGlobalIdByType(stored!.s3Data!.bucketId, GlobalIdEntity.Bucket),
      ]);
      expect(bucket).toEqual({ bucket_name: "media" });
    } finally {
      await s3.removeObject("media", key);
    }

    const url = "https://assets.invalid/" + library.owner.suffix;
    const external = await library.external({ externalId: "remote", url });
    expect(await library.read(external)).toMatchObject({
      id: external,
      provider: FileProvider.Url,
      url,
      originUrl: url,
      dimensions: null,
      durationMs: null,
      originalName: null,
      processingStatus: MediaProcessingStatus.Ready,
      s3Data: null,
      externalData: { externalId: "remote" },
    });
  },
);

zaytraTest(
  {
    sc: ["SC-c9u2", "SC-m1s9", "SC-h7k3", "SC-b2y6", "SC-c6z3"],
    surface,
    aspects: ["validation", "tenant-isolation"],
    title: "a wrong ID is an error, and an inaccessible file is null for every reason",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const outsider = await mediaLibrary(request, endpoints);
    const id = await library.external();
    const get = (key: string, tenant = library) =>
      graphqlResponse(
        request,
        endpoints.gateway,
        LibraryFileReadDocument,
        { id: key },
        tenant.owner.headers,
      );
    const configuration = encodeGlobalIdByType(randomUUID(), GlobalIdEntity.CdnConfiguration);
    for (const invalid of [configuration, "corrupted", fileId(id)]) {
      const { body } = await get(invalid);
      expect(body?.data?.file ?? null).toBeNull();
      expect(body?.errors).toMatchObject([{ extensions: { code: "BAD_USER_INPUT" } }]);
    }

    const twice = (tenant: typeof library) =>
      graphqlResponse(
        request,
        endpoints.gateway,
        `query Twice($id: ID!) {
          first: file(id: $id) { id originUrl }
          second: file(id: $id) { originUrl id }
        }`,
        { id },
        tenant.owner.headers,
      ).then(({ body }) => body);
    const file = { id, originUrl: (await library.read(id))!.originUrl };
    expect(await twice(library)).toEqual({ data: { first: file, second: file } });
    // The next request belongs to another tenant, before and after a hit of the first one.
    expect(await twice(outsider)).toEqual({ data: { first: null, second: null } });
    expect(await twice(library)).toEqual({ data: { first: file, second: file } });

    const trashed = await library.external();
    await library.trash(trashed);
    const [organizationGroup] = await library.db(
      `INSERT INTO media.asset_groups(id,owner_type,owner_id,organization_id)
       VALUES(gen_random_uuid(),'organization',$1::text,$2::uuid)
       ON CONFLICT(owner_type,owner_id) DO UPDATE SET owner_id=excluded.owner_id RETURNING id`,
      [library.organizationId, library.organizationId],
    );
    const shared = await library.external();
    await library.db("UPDATE media.files SET asset_group_id=$2 WHERE id=$1", [
      fileId(shared),
      organizationGroup.id,
    ]);
    const missing = encodeGlobalIdByType(randomUUID(), GlobalIdEntity.File);
    const s3 = await mediaStorage();
    const stored = await library.upload("#445566");
    await s3.removeObject("media", stored.key);
    expect((await library.read(stored.id))!.s3Data!.objectKey).toBe(stored.key);
    for (const [reason, key, tenant] of [
      ["missing", missing, library],
      ["in the trash", trashed, library],
      ["owned by the organization", shared, library],
      ["foreign", id, outsider],
      ["foreign with an object in S3", stored.id, outsider],
    ] as const) {
      const { status, body } = await get(key, tenant);
      expect({ status, body }, reason).toEqual({ status: 200, body: { data: { file: null } } });
    }
  },
);

zaytraTest(
  {
    sc: ["SC-y9s3", "SC-r2f8", "SC-k8x6", "SC-v5p1", "SC-a9r5"],
    surfaces: [surface, "Query.files"],
    aspect: "tenant-isolation",
    title: "relations of a file are ordered, counted and limited to what the library may show",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const outsider = await mediaLibrary(request, endpoints);
    const id = await library.external();
    const poster = await library.external({}, { mediaType: MediaType.Image });
    const foreign = await outsider.external({}, { mediaType: MediaType.Image });

    const preview = async () => (await library.read(id))?.previewFile;
    const setPreview = (target: string) =>
      library.db("UPDATE media.files SET preview_file_id=$2 WHERE id=$1", [
        fileId(id),
        fileId(target),
      ]);
    await setPreview(poster);
    expect(await preview()).toEqual({ id: poster });
    await setPreview(foreign);
    expect(await preview()).toBeNull();
    await library.trash(poster);
    await setPreview(poster);
    expect(await preview()).toBeNull();

    const slots = [
      ["video", 1],
      ["image", 5],
      ["video", 0],
      ["image", 2],
    ] as const;
    const sources: { id: string; kind: string; sortOrder: number }[] = [];
    for (const [kind, sortOrder] of slots) {
      const source = await library.external();
      sources.push({ id: source, kind: kind.toUpperCase(), sortOrder });
      const { userErrors } = await library.update(id, {
        sources: [
          {
            action: MediaSourceOperationAction.Create,
            sourceFileId: source,
            values: { kind, format: "raw", sortOrder },
          },
        ],
      });
      expect(userErrors).toEqual([]);
    }
    const [secondVideo, secondImage, firstVideo, firstImage] = sources;
    expect((await library.read(id))?.sources).toEqual(
      [firstImage, secondImage, firstVideo, secondVideo].map((source) => ({
        sourceFile: { id: source!.id },
        kind: source!.kind,
        format: "RAW",
        sortOrder: source!.sortOrder,
      })),
    );

    // A relation to a file of another library fails its element and shows nothing of the file.
    const corrupted = await library.external();
    await library.db(
      `INSERT INTO media.media_sources(media_file_id,source_file_id,kind,format,sort_order)
       VALUES($1,$2,'IMAGE','RAW',0)`,
      [fileId(corrupted), fileId(foreign)],
    );
    const { body: broken } = await graphqlResponse(
      request,
      endpoints.gateway,
      `query Broken($id: ID!) {
        plain: file(id: $id) { id }
        file(id: $id) { sources { kind sourceFile { id originUrl } } }
      }`,
      { id: corrupted },
      library.owner.headers,
    );
    expect(broken?.data).toEqual({ plain: { id: corrupted }, file: null });
    // The gateway keeps the reason in its log: a fault of the stored data is an internal error.
    expect(broken?.errors).toEqual([
      expect.objectContaining({
        message: "Internal server error",
        path: ["file"],
        extensions: { code: "INTERNAL_SERVER_ERROR" },
      }),
    ]);
    expect(JSON.stringify(broken)).not.toContain(foreign);

    const [product, category] = [randomUUID(), randomUUID()];
    await library.use(id, "product", product);
    await library.use(id, "product", randomUUID());
    await library.use(id, "category", category);
    // A second role of one entity is not a second user of the file.
    await library.db(
      `INSERT INTO media.file_back_refs(file_id,service,entity_type,entity_id,role)
       VALUES($1,'catalog','product',$2,'cover')`,
      [fileId(id), product],
    );
    const used = (await library.read(id))!.usage;
    expect(used).toMatchObject({ fileActive: true, totalCount: 3 });
    expect(used.byEntity.toSorted((a, b) => a.count - b.count)).toEqual([
      { entityType: "category", count: 1 },
      { entityType: "product", count: 2 },
    ]);
    expect(JSON.stringify(used)).not.toContain(product);

    // A reference that outlived the deletion is history.
    await library.use(poster, "product", product);
    const { nodes } = await library.list({ state: FileStateScope.Deleted });
    expect(nodes).toMatchObject([
      { id: poster, usage: { fileActive: false, totalCount: 0, byEntity: [] } },
    ]);
  },
);

zaytraTest(
  {
    sc: ["SC-q3m5", "SC-l4r7", "SC-m8z2", "SC-q1b6", "SC-w9c4"],
    surface,
    aspect: "happy-path",
    title: "delivery picks one profile for the file and the country and changes nothing",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const s3 = await mediaStorage();
    const { id, key } = await library.upload("#221144");
    try {
      const { file } = await library.rows(id);
      await library.cdn(
        [
          { name: "main", isDefault: true, transform: { maxWidth: 1000 } },
          { name: "off", enabled: false },
          { name: "ukraine" },
          { name: "poland" },
          { name: "late" },
        ],
        [
          { profile: "late", priority: 30, conditions: { countries: ["UA", "PL", "DE"] } },
          { profile: "ukraine", priority: 10, conditions: { countries: ["UA"] } },
          { profile: "off", priority: 1, conditions: { countries: ["PL"] } },
          {
            profile: "poland",
            priority: 20,
            conditions: { countries: ["PL"], mediaTypes: ["IMAGE"], mimeTypes: ["image/*"] },
          },
          { profile: "late", priority: 5, conditions: { countries: ["UA"], extensions: ["mp4"] } },
        ],
      );
      const snapshot = async () => ({
        file: await library.rows(id),
        profiles: await library.db(
          "SELECT * FROM media.cdn_configurations WHERE asset_group_id=$1 ORDER BY id",
          [file.asset_group_id],
        ),
        rules: await library.db(
          "SELECT * FROM media.cdn_routing_rules WHERE asset_group_id=$1 ORDER BY id",
          [file.asset_group_id],
        ),
        events: await library.db("SELECT count(*) FROM public.domain_events WHERE scope_id=$1", [
          library.organizationId,
        ]),
      });
      const before = await snapshot();
      const deliver = async (country?: string, transform?: ImageTransformInput) => {
        const send = async () =>
          (
            await graphql(
              request,
              endpoints.gateway,
              LibraryFileDeliveryDocument,
              { id, country, transform },
              library.owner.headers,
            )
          ).file!;
        const first = await send();
        expect(await send()).toEqual(first);
        expect(first.originUrl).toBe(file.url);
        return first.url;
      };
      const host = async (country: string) => new URL(await deliver(country)).host;

      const transform = {
        maxWidth: 320,
        maxHeight: 240,
        fit: ImageFitMode.Cover,
        preferredContentType: ImageContentType.Webp,
        quality: 80,
      };
      const url = new URL(await deliver(undefined, transform));
      expect(url.host).toBe("main.invalid");
      expect(decodeURIComponent(url.pathname)).toBe("/" + key);
      expect(Object.fromEntries(url.searchParams)).toMatchObject({
        width: "320",
        height: "240",
        fit: "cover",
        format: "webp",
        quality: "80",
      });
      // A transform outside the limits of the profile falls back to the origin.
      expect(await deliver(undefined, { maxWidth: 1001 })).toBe(file.url);

      expect(await host("UA")).toBe("ukraine.invalid");
      expect(await host("ua")).toBe("ukraine.invalid");
      expect(await host("PL")).toBe("poland.invalid");
      expect(await host("DE")).toBe("late.invalid");
      expect(await host("FR")).toBe("main.invalid");
      expect(await snapshot()).toEqual(before);
    } finally {
      await s3.removeObject("media", key);
    }
  },
);

zaytraTest(
  {
    sc: ["SC-t3j6", "SC-a7u1"],
    surfaces: [surface, "Query.files"],
    aspects: ["auth-forbidden", "tenant-isolation"],
    title: "a permission to read media opens one project and says nothing about the other",
  },
  async ({ request, endpoints }) => {
    const { owner, apply } = await membership(request, endpoints);
    const member = await memberSession(request, endpoints);
    const { projectCreate } = await graphql(
      request,
      endpoints.gateway,
      ProjectCreateDocument,
      {
        input: {
          organizationId: owner.organizationId,
          name: `closed-${owner.suffix}`,
          displayName: "Closed",
        },
      },
      owner.headers,
    );
    expect(projectCreate.userErrors).toEqual([]);
    const open = await mediaLibrary(request, endpoints, owner);
    const closed = await mediaLibrary(request, endpoints, {
      ...owner,
      suffix: `closed-${owner.suffix}`,
      project: projectCreate.project!,
      headers: { ...owner.headers, "x-project-name": projectCreate.project!.name },
    });
    const domain = async (library: typeof open) =>
      (
        await graphql(
          request,
          endpoints.gateway,
          ProjectAssignmentsDocument,
          {},
          library.owner.headers,
        )
      ).currentProject!.membership.domain;
    await apply({
      members: [
        {
          action: OrganizationMemberOperationAction.Invite,
          invite: {
            email: member.user.email,
            roles: [
              { domain: await domain(open), role: "manager" },
              { domain: await domain(closed), role: "viewer" },
            ],
          },
        },
      ],
    });
    const ownFile = await open.external();
    const hidden = await closed.external({ originalName: "Hidden" });
    const missing = encodeGlobalIdByType(randomUUID(), GlobalIdEntity.File);
    const as = (library: typeof open) => ({
      ...library.owner.headers,
      authorization: member.headers.authorization,
    });
    const read = (library: typeof open, id: string) =>
      graphqlResponse(request, endpoints.gateway, LibraryFileReadDocument, { id }, as(library));
    const list = (library: typeof open, id: string) =>
      graphqlResponse(
        request,
        endpoints.gateway,
        LibraryFilesDocument,
        { where: { id: { _eq: id } } },
        as(library),
      );

    expect((await read(open, ownFile)).body?.data?.file?.id).toBe(ownFile);
    expect((await list(open, ownFile)).body?.data?.files.totalCount).toBe(1);
    // The other project stays closed for an ID that the member knows, also through a filter.
    expect((await read(open, hidden)).body).toEqual({ data: { file: null } });
    expect((await list(open, hidden)).body?.data?.files).toMatchObject({
      totalCount: 0,
      edges: [],
    });

    for (const send of [read, list]) {
      const [existing, absent] = [await send(closed, hidden), await send(closed, missing)];
      expect(existing.body?.errors).toMatchObject([{ extensions: { code: "FORBIDDEN" } }]);
      expect(existing.body?.data ?? {}).not.toHaveProperty("file.id");
      expect(existing.body?.data ?? {}).not.toHaveProperty("files.totalCount");
      expect(existing.status).toBe(absent.status);
      expect(existing.body).toEqual(absent.body);
      expect(JSON.stringify(existing.body)).not.toMatch(/Hidden|assets\.invalid/);
    }
  },
);
