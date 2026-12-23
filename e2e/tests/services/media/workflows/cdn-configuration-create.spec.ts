import { randomUUID } from "node:crypto";
import { siblingProject } from "../../../../fixtures/audit.js";
import { fields, mediaSettings, viewedSettings, WINDOW } from "../../../../fixtures/cdn.js";
import { mediaLibrary } from "../../../../fixtures/media.js";
import { session } from "../../../../fixtures/session.js";
import { mediaStorage } from "../../../../fixtures/storage.js";
import { expect, recordWorkflowExecution, zaytraTest } from "../../../../fixtures/testing.js";

const workflow = "media.cdnConfigurationCreate";
const input = (params: Record<string, unknown> = {}) => ({
  name: `cdn-${randomUUID()}`,
  provider: "custom",
  baseUrl: "https://cdn.example",
  ...params,
});

zaytraTest(
  {
    sc: ["SC-cc1b", "SC-cc4f"],
    workflow,
    aspects: ["happy-path", "tenant-isolation"],
    title: "a minimal configuration gets the defaults and belongs to one project",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const outsider = await mediaSettings(request, endpoints);
    const params = input();
    const { configuration, userErrors } = await media.create(params);
    expect(userErrors).toEqual([]);
    const stored = await media.configurations();
    expect(stored).toEqual([
      expect.objectContaining({
        id: configuration!.id,
        name: params.name,
        provider: "custom",
        base_url: "https://cdn.example",
        path_prefix: "",
        enabled: true,
        is_default: false,
        signing_mode: "NONE",
        transform_strategy: "NONE",
        secret_ref: null,
        url_template: null,
        provider_config: {},
        transform_config: {},
      }),
    ]);
    expect(await outsider.configurations()).toEqual([]);
    const foreign = await outsider.update(configuration!.id, [fields({ name: "taken over" })]);
    expect(foreign).toMatchObject({ configuration: null, userErrors: [{ code: "NOT_FOUND" }] });
    expect(await media.configurations()).toEqual(stored);
  },
);

zaytraTest(
  {
    sc: "SC-cc1c",
    workflow,
    aspect: "auth-forbidden",
    title: "a member without write access to project data creates neither a group nor a setting",
  },
  async ({ request, endpoints }) => {
    const { settings, viewed } = await viewedSettings(request, endpoints);
    const params = input();
    const groups = () =>
      settings.db("SELECT id FROM media.asset_groups WHERE owner_id=$1", [settings.projectId]);
    const before = await groups();
    const denied = await viewed.broker.start(viewed.commands.create(params));
    expect(denied.status, JSON.stringify(denied)).toBe(403);
    recordWorkflowExecution({ workflow, ok: false, errorCode: denied.error!.code });
    expect(await groups()).toEqual(before);
    expect(
      await settings.db("SELECT id FROM media.cdn_configurations WHERE name=$1", [params.name]),
    ).toEqual([]);
    expect(await settings.events("cdnConfigurationCreated")).toEqual([]);
    expect((await settings.create(params)).userErrors).toEqual([]);
  },
);

zaytraTest(
  {
    sc: "SC-cc2w",
    workflow,
    aspect: "validation",
    title: "the base URL and the path prefix are stored in canonical form",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const { configuration, userErrors } = await media.create(
      input({ baseUrl: "  https://CDN.Example:443/assets/ ", pathPrefix: " ///img/2024// " }),
    );
    expect(userErrors).toEqual([]);
    expect(await media.row("cdn_configurations", configuration!.id)).toMatchObject({
      base_url: "https://cdn.example/assets",
      path_prefix: "img/2024",
    });
  },
);

zaytraTest(
  {
    sc: ["SC-cc2x", "SC-cc3p", "SC-cc3q", "SC-cc7k", "SC-cc8p"],
    workflow,
    aspect: "validation",
    title: "an unsafe address, signing without a secret, template or option creates nothing",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const refused = [
      ...[
        "/assets",
        "ftp://cdn.example",
        "https://",
        "https://user:pass@cdn.example",
        "https://cdn.example?v=1",
        "https://169.254.169.254",
      ].map((baseUrl) => ({
        params: { baseUrl },
        error: { code: "INVALID_BASE_URL", field: ["baseUrl"] },
      })),
      {
        params: { signingMode: "hmac-v1" },
        error: { code: "SECRET_REF_REQUIRED", field: ["secretRef"] },
      },
      ...[
        "https://other.example/{objectPath}",
        "{baseUrl}/{objectPath}?t={token}",
        "{baseUrl}/{objectPath}/{objectPath}",
        "{baseUrl}/{{objectPath}}",
        "{baseUrl}/{objectPath}?w={width",
        "{baseUrl}/{objectPath}#{width}",
        "{baseUrl}/image.jpg",
      ].map((urlTemplate) => ({
        params: { urlTemplate },
        error: { code: "INVALID_URL_TEMPLATE", field: ["urlTemplate"] },
      })),
      ...[{ accessToken: "secret" }, { options: { api_key: "secret" } }].map((providerConfig) => ({
        params: { providerConfig },
        error: { code: "INVALID_PROVIDER_CONFIG", field: ["providerConfig"] },
      })),
      { params: { name: " " }, error: { field: ["name"] } },
      { params: { pathPrefix: "a/../b" }, error: { field: ["pathPrefix"] } },
    ];
    for (const { params, error } of refused) {
      expect(await media.create(input(params)), JSON.stringify(params)).toMatchObject({
        configuration: null,
        userErrors: [error],
      });
    }
    expect(await media.configurations()).toEqual([]);
    expect(await media.events("cdnConfigurationCreated")).toEqual([]);
  },
);

zaytraTest(
  {
    sc: ["SC-cc8n", "SC-cc7j"],
    workflow,
    surface: "Query.file",
    aspect: "happy-path",
    title: "a valid transform configuration is stored and shapes the delivery URL",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const media = await mediaSettings(request, endpoints, owner);
    const library = await mediaLibrary(request, endpoints, owner);
    const s3 = await mediaStorage();
    const file = await library.upload("#336699");
    try {
      const transformConfig = {
        defaultWidth: 320,
        minWidth: 100,
        maxWidth: 640,
        defaultFormat: "webp",
        allowedFormats: ["webp", "avif"],
        parameterMap: { width: "w", format: "fm", scale: "dpr" },
      };
      const { configuration, userErrors } = await media.create(
        input({ isDefault: true, pathPrefix: "img", transformConfig }),
      );
      expect(userErrors).toEqual([]);
      const row = await media.row("cdn_configurations", configuration!.id);
      expect(row.transform_config).toEqual(transformConfig);

      const url = new URL((await media.deliver(file.id)).url);
      expect(url.origin).toBe("https://cdn.example");
      expect(decodeURIComponent(url.pathname)).toBe(`/img/${file.key}`);
      expect(Object.fromEntries(url.searchParams)).toEqual({ w: "320", fm: "webp", dpr: "1" });
      const resized = new URL((await media.deliver(file.id, { transform: { maxWidth: 640 } })).url);
      expect(resized.searchParams.get("w")).toBe("640");
      // The range of the configuration applies to requests too.
      const outside = await media.deliver(file.id, { transform: { maxWidth: 641 } });
      expect(outside.url).toBe(outside.originUrl);

      const templated = await media.configuration({
        isDefault: true,
        urlTemplate: "{baseUrl}/w{width}/{objectPath}?fm={format}",
      });
      expect((await media.row("cdn_configurations", templated)).url_template).toBe(
        "{baseUrl}/w{width}/{objectPath}?fm={format}",
      );
      const rendered = await media.deliver(file.id, { transform: { maxWidth: 200 } });
      expect(new URL(rendered.url).origin).toBe("https://cdn.example");
      expect(decodeURIComponent(new URL(rendered.url).pathname)).toBe(`/w200/${file.key}`);
    } finally {
      await s3.removeObject("media", file.key);
    }
  },
);

zaytraTest(
  {
    sc: "SC-cc5u",
    workflow,
    aspect: "validation",
    title: "a taken name is refused and does not touch the default of the project",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const params = input({ isDefault: true });
    expect((await media.create(params)).userErrors).toEqual([]);
    const stored = await media.configurations();
    const taken = { ...params, name: ` ${params.name} `, provider: "another" };
    expect(await media.create(taken)).toMatchObject({
      configuration: null,
      userErrors: [{ code: "ALREADY_EXISTS", field: ["name"] }],
    });
    expect(await media.configurations()).toEqual(stored);
    expect(await media.events("cdnConfigurationCreated")).toHaveLength(1);
  },
);

zaytraTest(
  {
    sc: "SC-cc5w",
    workflow,
    aspect: "tenant-isolation",
    title: "two projects keep independent configurations of one name",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const first = await mediaSettings(request, endpoints, owner);
    const second = await mediaSettings(
      request,
      endpoints,
      await siblingProject(request, endpoints.gateway, owner),
    );
    const params = input();
    const ids = [];
    for (const media of [first, second]) {
      const { configuration, userErrors } = await media.create(params);
      expect(userErrors).toEqual([]);
      ids.push(configuration!.id);
    }
    expect(ids[0]).not.toBe(ids[1]);
    const stored = [await first.configurations(), await second.configurations()];
    expect(stored).toEqual(ids.map((id) => [expect.objectContaining({ id, name: params.name })]));
    expect(stored[0]![0].asset_group_id).not.toBe(stored[1]![0].asset_group_id);
  },
);

zaytraTest(
  {
    sc: "SC-cc5x",
    workflow,
    aspect: "happy-path",
    title: "a new default replaces the previous one in the same transaction",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const previous = await media.configuration({ isDefault: true });
    // A default is always enabled, whatever the command says.
    const next = await media.configuration({ isDefault: true, enabled: false });
    const states = await media.db(
      `SELECT id, is_default, enabled, xmin::text AS writer FROM media.cdn_configurations
       WHERE id = ANY($1)`,
      [[previous, next]],
    );
    const state = (id: string) => states.find((row) => row.id === id);
    expect(state(previous)).toMatchObject({ is_default: false, enabled: true });
    expect(state(next)).toMatchObject({ is_default: true, enabled: true });
    expect(state(next)!.writer).toBe(state(previous)!.writer);
  },
);

zaytraTest(
  {
    sc: "SC-cc9s",
    workflow,
    aspect: "idempotency",
    title: "a retry inside the window returns the first configuration without a second event",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const params = input();
    const at = Date.now();
    type Result = { configuration: { id: string }; userErrors: [] };
    const first = await media.run<Result>(media.commands.create(params, { at }));
    const retry = await media.run<Result>(media.commands.create(params, { at: at + WINDOW - 1 }));
    expect(retry).toEqual(first);
    expect(first.result.userErrors).toEqual([]);
    expect(await media.configurations()).toEqual([
      expect.objectContaining({ id: first.result.configuration.id }),
    ]);
    expect(await media.events("cdnConfigurationCreated")).toHaveLength(1);
  },
);
