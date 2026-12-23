import { randomUUID } from "node:crypto";
import { eventOf, mediaSettings, viewedSettings, WINDOW } from "../../../../fixtures/cdn.js";
import { expect, recordWorkflowExecution, zaytraTest } from "../../../../fixtures/testing.js";

const workflow = "media.bucketCreate";
const bucketName = () => `e2e-${randomUUID()}`;

zaytraTest(
  {
    sc: ["SC-bk1b", "SC-bk3p", "SC-bk5u"],
    workflow,
    aspects: ["happy-path", "tenant-isolation"],
    title: "a minimal bucket gets the defaults, belongs to one project and publishes one event",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const neighbour = await mediaSettings(request, endpoints);
    const name = bucketName();
    const { bucket, userErrors } = await media.createBucket({ bucketName: name });
    expect(userErrors).toEqual([]);
    const { id } = bucket!;
    const { projectId } = media;
    const ofProject = "SELECT id FROM media.buckets WHERE project_id=$1";
    expect(await media.db(ofProject, [projectId])).toEqual([{ id }]);
    expect(await media.db(ofProject, [neighbour.projectId])).toEqual([]);
    const row = await media.row("buckets", id);
    expect(row).toMatchObject({
      project_id: projectId,
      bucket_name: name,
      region: "us-east-1",
      status: "active",
      priority: 0,
      endpoint_url: null,
      deleted_at: null,
    });
    expect(row.created_at).toBeInstanceOf(Date);
    expect(row.updated_at).toBeInstanceOf(Date);
    const subject = { type: "Bucket", id };
    expect(await media.events("bucketCreated")).toEqual([
      expect.objectContaining({
        ...eventOf(media, subject),
        emit_key: `bucket:${id}`,
        payload: { bucketId: id, projectId },
      }),
    ]);
    expect(await media.audits("bucketCreated")).toEqual([
      expect.objectContaining({
        kind: "aggregate-mutation",
        schemaVersion: 1,
        command: "bucketCreate",
        action: "CREATE",
        aggregate: subject,
        operations: [
          { position: 0, type: "bucketCreate", action: "CREATE", target: subject, changes: [] },
        ],
      }),
    ]);
  },
);

zaytraTest(
  {
    sc: "SC-bk1c",
    workflow,
    aspect: "auth-forbidden",
    title: "a member without write access to project data cannot create a bucket",
  },
  async ({ request, endpoints }) => {
    const { settings, viewed } = await viewedSettings(request, endpoints);
    const name = bucketName();
    const denied = await viewed.broker.start(viewed.commands.createBucket({ bucketName: name }));
    expect(denied.status, JSON.stringify(denied)).toBe(403);
    recordWorkflowExecution({ workflow, ok: false, errorCode: denied.error!.code });
    expect(await settings.db("SELECT id FROM media.buckets WHERE bucket_name=$1", [name])).toEqual(
      [],
    );
    expect(await settings.events("bucketCreated")).toEqual([]);
    // The same command is accepted from the owner, so only the permission made the difference.
    expect((await settings.createBucket({ bucketName: name })).userErrors).toEqual([]);
  },
);

zaytraTest(
  {
    sc: ["SC-bk2w", "SC-bk6j"],
    workflow,
    aspect: "validation",
    title: "bucket parameters are stored in canonical form",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const name = bucketName();
    const { bucket, userErrors } = await media.createBucket({
      bucketName: `  ${name.toUpperCase()}\t`,
      region: " eu-central-1 ",
      status: " archived ",
      endpointUrl: "  https://Storage.Example:443/  ",
      priority: 1000,
    });
    expect(userErrors).toEqual([]);
    expect(await media.row("buckets", bucket!.id)).toMatchObject({
      bucket_name: name,
      region: "eu-central-1",
      status: "archived",
      endpoint_url: "https://storage.example",
      priority: 1000,
    });
  },
);

zaytraTest(
  {
    sc: "SC-bk2x",
    workflow,
    aspect: "validation",
    title: "a fractional, negative or too large priority creates nothing",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    for (const priority of [1.5, -1, 1001]) {
      const refused = await media.createBucket({ bucketName: bucketName(), priority });
      expect(refused, `priority ${priority}`).toMatchObject({
        bucket: null,
        userErrors: [{ field: ["priority"] }],
      });
    }
    expect(
      await media.db("SELECT id FROM media.buckets WHERE project_id=$1", [media.projectId]),
    ).toEqual([]);
    expect(await media.events("bucketCreated")).toEqual([]);
  },
);

zaytraTest(
  {
    sc: ["SC-bk2y", "SC-bk6k"],
    workflow,
    aspect: "validation",
    title: "an invalid name, region, status or endpoint creates nothing",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const refused = [
      ...[
        "",
        "  ",
        "ab",
        "a".repeat(64),
        "under_score",
        "-dash",
        "two..dots",
        "10.0.0.1",
        "xn--a",
      ].map((name) => ({ params: { bucketName: name }, error: { field: ["bucketName"] } })),
      { params: { region: "Europe" }, error: { field: ["region"] } },
      { params: { status: "deleted" }, error: { field: ["status"] } },
      ...[
        "storage.example",
        "http://storage.example",
        "https://user:pass@storage.example",
        "https://storage.example?token=secret",
        "https://storage.example/bucket",
        "https://169.254.169.254",
      ].map((endpointUrl) => ({
        params: { endpointUrl },
        error: { code: "INVALID_ENDPOINT_URL", field: ["endpointUrl"] },
      })),
    ];
    for (const { params, error } of refused) {
      const result = await media.createBucket({ bucketName: bucketName(), ...params });
      expect(result.bucket, JSON.stringify(params)).toBeNull();
      expect(result.userErrors[0], JSON.stringify(params)).toMatchObject(error);
    }
    expect(
      await media.db("SELECT id FROM media.buckets WHERE project_id=$1", [media.projectId]),
    ).toEqual([]);
    expect(await media.events("bucketCreated")).toEqual([]);
  },
);

zaytraTest(
  {
    sc: ["SC-bk4f", "SC-bk4g"],
    workflow,
    aspects: ["validation", "tenant-isolation"],
    title: "a bucket name belongs to the first command, also when two run together",
  },
  async ({ request, endpoints }) => {
    const first = await mediaSettings(request, endpoints);
    const second = await mediaSettings(request, endpoints);
    const params = { bucketName: bucketName() };
    const results = await Promise.all([first.createBucket(params), second.createBucket(params)]);
    results.push(await first.createBucket({ bucketName: params.bucketName.toUpperCase() }));
    const stored = await first.db("SELECT id FROM media.buckets WHERE bucket_name=$1", [
      params.bucketName,
    ]);
    expect(stored).toHaveLength(1);
    expect(results.flatMap(({ bucket }) => bucket ?? [])).toEqual(stored);
    const refused = results.filter(({ bucket }) => !bucket);
    expect(refused).toHaveLength(2);
    for (const { userErrors } of refused) {
      expect(userErrors).toMatchObject([{ code: "ALREADY_EXISTS", field: ["bucketName"] }]);
    }
    const events = [
      ...(await first.events("bucketCreated")),
      ...(await second.events("bucketCreated")),
    ];
    expect(events).toHaveLength(1);
  },
);

zaytraTest(
  {
    sc: "SC-bk7n",
    workflow,
    aspect: "happy-path",
    title: "a bucket on an unreachable endpoint is only registered",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    // The host cannot be resolved, so any call to the storage would fail the command.
    const endpointUrl = `https://${randomUUID()}.invalid`;
    const { bucket, userErrors } = await media.createBucket({
      bucketName: bucketName(),
      endpointUrl,
    });
    expect(userErrors).toEqual([]);
    expect(await media.row("buckets", bucket!.id)).toMatchObject({ endpoint_url: endpointUrl });
    expect(await media.events("bucketCreated")).toEqual([
      expect.objectContaining({ payload: { bucketId: bucket!.id, projectId: media.projectId } }),
    ]);
  },
);

zaytraTest(
  {
    sc: "SC-bk8q",
    workflow,
    aspect: "idempotency",
    title: "two equal commands in one window share the workflow, the bucket and the event",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const name = bucketName();
    const at = Date.now();
    const content = { bucketName: name };
    type Result = { bucket: { id: string }; userErrors: [] };
    const first = await media.run<Result>(
      media.commands.createBucket({ bucketName: name }, { at, content }),
    );
    const second = await media.run<Result>(
      media.commands.createBucket({ bucketName: ` ${name} ` }, { at: at + WINDOW - 1, content }),
    );
    expect(second).toEqual(first);
    expect(first.result.userErrors).toEqual([]);
    expect(
      await media.db("SELECT id FROM media.buckets WHERE project_id=$1", [media.projectId]),
    ).toEqual([{ id: first.result.bucket.id }]);
    expect(await media.events("bucketCreated")).toHaveLength(1);
  },
);
