import {
  FileUploadFromUrlJobStatus,
  UploadFromUrlDocument,
  UploadFromUrlJobDocument,
} from "../../../../../codegen/graphql.js";
import { test } from "../../../../../fixtures/api.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { imageServer, mediaLibrary, objectKey } from "../../../../../fixtures/media.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { mediaStorage } from "../../../../../fixtures/storage.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-uij1",
    surfaces: ["Mutation.fileUploadFromUrl", "Query.fileUploadFromUrlJob"],
    aspects: ["idempotency", "validation", "tenant-isolation"],
    title: "a batch of 1 to 20 links is one job of the project for everyone who repeats it",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(120000);
    const { owner, project, invite } = await membership(request, endpoints);
    const colleague = await memberSession(request, endpoints);
    const viewer = await memberSession(request, endpoints);
    const { domain } = await project();
    await invite(colleague.user.email, domain, "manager");
    await invite(viewer.user.email, domain, "viewer");
    const library = await mediaLibrary(request, endpoints, owner);
    const outsider = await mediaLibrary(request, endpoints);
    const as = (account: typeof viewer) => ({
      ...owner.headers,
      authorization: account.headers.authorization,
    });
    const jobs = () =>
      library.db("SELECT id FROM media.url_upload_job WHERE project_id=$1", [library.projectId]);
    const s3 = await mediaStorage();
    await library.ready();
    const server = await imageServer("#13579b");
    const links = (count: number) =>
      Array.from({ length: count }, (_, index) => `${server.origin}/${index}.png`);
    try {
      for (const count of [0, 21]) {
        expect(await library.importUrls("limit", links(count))).toEqual({
          job: null,
          userErrors: [{ code: "LIMIT_EXCEEDED", field: ["input", "urls"] }],
        });
      }
      const invalid = await library.importUrls("limit", [...links(1), "ftp://assets.invalid/a"]);
      expect(invalid).toEqual({
        job: null,
        userErrors: [{ code: "INVALID_IMAGE_URL", field: ["input", "urls", "1"] }],
      });
      const input = { requestKey: "batch", urls: links(20) };
      const denied = await graphqlResponse(
        request,
        endpoints.gateway,
        UploadFromUrlDocument,
        { input },
        as(viewer),
      );
      expect(denied.body?.errors).toMatchObject([{ extensions: { code: "FORBIDDEN" } }]);
      expect(await jobs()).toEqual([]);
      expect(server.downloads).toEqual([]);

      const repeat = async () =>
        (await graphql(request, endpoints.gateway, UploadFromUrlDocument, { input }, as(colleague)))
          .fileUploadFromUrl;
      const [first, concurrent] = await Promise.all([
        library.importUrls(input.requestKey, input.urls),
        repeat(),
      ]);
      expect(first.userErrors).toEqual([]);
      expect(concurrent.userErrors).toEqual([]);
      const { id } = first.job!;
      expect(first.job).toMatchObject({ totalCount: 20 });
      expect(concurrent.job!.id).toBe(id);
      expect(await jobs()).toHaveLength(1);
      await expect
        .poll(async () => (await library.job(id))?.status, { timeout: 90000 })
        .toBe(FileUploadFromUrlJobStatus.Completed);
      const completed = await library.job(id);
      expect(completed).toMatchObject({ completedCount: 20, succeededCount: 20, failedCount: 0 });
      expect(completed!.items.map((item) => item.sourceUrl)).toEqual(input.urls);
      expect(server.downloads.toSorted()).toEqual(
        input.urls.map((url) => new URL(url).pathname).toSorted(),
      );

      for (const retry of [
        await library.importUrls(input.requestKey, input.urls),
        await repeat(),
      ]) {
        expect(retry).toEqual({ job: completed, userErrors: [] });
      }
      expect(server.downloads).toHaveLength(20);
      for (const [headers, urls] of [
        [owner.headers, links(19)],
        [as(colleague), links(20).toReversed()],
      ] as const) {
        const { fileUploadFromUrl } = await graphql(
          request,
          endpoints.gateway,
          UploadFromUrlDocument,
          { input: { ...input, urls } },
          headers,
        );
        expect(fileUploadFromUrl).toMatchObject({
          job: null,
          userErrors: [{ code: "IDEMPOTENCY_CONFLICT" }],
        });
      }
      expect(await jobs()).toHaveLength(1);

      expect(await outsider.job(id)).toBeNull();
      const unreadable = await graphqlResponse(
        request,
        endpoints.gateway,
        UploadFromUrlJobDocument,
        { id },
        as(viewer),
      );
      expect(unreadable.body?.data?.fileUploadFromUrlJob ?? null).toBeNull();
      expect(unreadable.body?.errors).toMatchObject([{ extensions: { code: "FORBIDDEN" } }]);
    } finally {
      server.close();
      const { nodes } = await library.list();
      await s3.removeObjects(
        "media",
        nodes.map((node) => objectKey(node.originUrl!)),
      );
    }
  },
);
