import { expect, jest, test } from "@jest/globals";
import { CdnAdapterRegistry, type CdnAdapterContext } from "./CdnAdapterRegistry.js";
import { CdnDeliveryService, type ImageTransformOptions } from "./CdnDeliveryService.js";
import { bunnyTransformAdapter } from "./adapters/bunnyTransformAdapter.js";
import { composedOptionsTransformAdapter } from "./adapters/composedOptionsTransformAdapter.js";
import type { File, CdnConfiguration, CdnRoutingRule } from "../../repositories/models/index.js";

const adapters = new CdnAdapterRegistry();
adapters.registerTransform("composed-options-v1", composedOptionsTransformAdapter);
adapters.registerTransform("bunny-v1", bunnyTransformAdapter);
const delivery = new CdnDeliveryService(adapters);
const file = { url: "https://origin.test/image", assetGroupId: "group", access: "PUBLIC" } as File;
const profile = {
  id: "cdn",
  assetGroupId: "group",
  enabled: true,
  isDefault: true,
  signingMode: "NONE",
  pathPrefix: "img",
  baseUrl: "https://cdn.test/base?v=1",
  transformStrategy: "NONE",
  transformConfig: {},
} as CdnConfiguration;
const resolve = (configuration: CdnConfiguration, quality = 80) =>
  delivery.resolve(
    file,
    { rules: [], configurations: [configuration], objectPath: "a b.png" },
    { transform: { quality, maxWidth: 120, fit: "COVER", gravity: "CENTER" } },
  );
test.each(["path", "query"])(
  "composed %s preserves path and unrelated query parameters",
  async (placement) => {
    const result = await resolve({
      ...profile,
      transformStrategy: "composed-options-v1",
      transformConfig: {
        compose: {
          placement,
          itemSeparator: ",",
          pairSeparator: "_",
          queryParamName: "tr",
          keyMap: { width: "w", quality: "q" },
        },
      },
    });
    const url = new URL(result.url);
    expect(url.pathname).toBe(
      placement === "path" ? "/base/img/w_120,q_80/a%20b.png" : "/base/img/a%20b.png",
    );
    expect(url.searchParams.get("v")).toBe("1");
    expect(url.searchParams.has("width")).toBe(false);
    expect(url.searchParams.get("tr")).toBe(placement === "query" ? "w_120,q_80" : null);
  },
);
test("Bunny receives only its own crop parameters", async () => {
  const result = await resolve({ ...profile, transformStrategy: "bunny-v1" });
  expect(result.url).toBe(
    "https://cdn.test/base/img/a%20b.png?v=1&width=120&quality=80&crop=true&crop_gravity=center",
  );
});
test("SC-c9p4 range and corrupt map fall back before adapters", async () => {
  expect((await resolve(profile, 101)).url).toBe(file.url);
  for (const transformConfig of [
    { parameterMap: { unknown: "value" } },
    { minWidth: 200, maxWidth: 100 },
  ]) {
    const { service, transform, sign } = observed();
    const corrupt = { ...observedProfile, transformConfig } as CdnConfiguration;
    expect(await deliver(service, corrupt)).toMatchObject({
      url: file.url,
      fallback: true,
      userErrors: [{ code: "INVALID_TRANSFORM_CONFIGURATION" }],
    });
    expect(transform).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
  }
});
test("SC-y5d8 request overrides rule and rule overrides defaults", async () => {
  const config = {
    ...profile,
    transformConfig: { defaultFormat: "png", parameterMap: { format: "fm", width: "w" } },
  };
  const rule = {
    enabled: true,
    assetGroupId: "group",
    cdnConfigurationId: "cdn",
    conditions: {},
    transformOverrides: { preferredContentType: "WEBP" },
  } as CdnRoutingRule;
  const data = { rules: [rule], configurations: [config], objectPath: "file" };
  expect(new URL((await delivery.resolve(file, data)).url).searchParams.get("fm")).toBe("webp");
  const url = new URL(
    (await delivery.resolve(file, data, { transform: { preferredContentType: "image/AVIF" } })).url,
  );
  expect(url.searchParams.get("fm")).toBe("avif");
  expect(url.searchParams.get("scale")).toBe("1");
});
test("SC-a2j4 every transform value of the request wins over the rule and the defaults", async () => {
  const configuration = {
    ...profile,
    transformConfig: {
      defaultFormat: "png",
      defaultQuality: 50,
      parameterMap: { format: "fm", width: "w", height: "h", quality: "q", fit: "fit" },
    },
  };
  const rule = {
    enabled: true,
    assetGroupId: "group",
    cdnConfigurationId: "cdn",
    conditions: {},
    transformOverrides: {
      maxWidth: 10,
      maxHeight: 20,
      fit: "CONTAIN",
      preferredContentType: "JPG",
      quality: 30,
    },
  } as unknown as CdnRoutingRule;
  const data = { rules: [rule], configurations: [configuration], objectPath: "file.png" };
  const sent = async (transform?: ImageTransformOptions) => {
    const result = await delivery.resolve(file, data, { transform });
    expect(result).toMatchObject({ fallback: false, userErrors: [], configuration: { id: "cdn" } });
    const url = new URL(result.url);
    expect(url.origin + url.pathname).toBe("https://cdn.test/base/img/file.png");
    return ["w", "h", "fit", "fm", "q"].map((name) => url.searchParams.get(name)?.toLowerCase());
  };
  expect(await sent()).toEqual(["10", "20", "contain", "jpg", "30"]);
  expect(
    await sent({
      maxWidth: 640,
      maxHeight: 480,
      fit: "COVER",
      preferredContentType: "WEBP",
      quality: 90,
    }),
  ).toEqual(["640", "480", "cover", "webp", "90"]);
});
test("SC-k7s6 a file without a matching rule and an enabled default keeps its origin", async () => {
  const rule = {
    enabled: true,
    assetGroupId: "group",
    cdnConfigurationId: "cdn",
    conditions: { countries: ["UA"] },
    transformOverrides: {},
  } as unknown as CdnRoutingRule;
  for (const configurations of [
    [],
    [{ ...profile, enabled: false }],
    [{ ...profile, isDefault: false }],
    [{ ...profile, assetGroupId: "other" }],
  ]) {
    const data = { rules: [rule], configurations, objectPath: "a.png" };
    expect(await delivery.resolve(file, data, { country: "PL" })).toEqual({
      url: file.url,
      originUrl: file.url,
      configuration: null,
      routingRule: null,
      fallback: true,
      userErrors: [],
    });
  }
});

const secret = "vault://cdn/signing";
const observedProfile = {
  ...profile,
  transformStrategy: "observed",
  signingMode: "observed",
  secretRef: secret,
} as CdnConfiguration;
/** Adapters that pass the URL through and record their calls. */
function observed() {
  const registry = new CdnAdapterRegistry();
  const transform = jest.fn(({ url }: CdnAdapterContext) => url);
  const sign = jest.fn(({ url }: CdnAdapterContext) => url + "&signed=1");
  registry.registerTransform("observed", transform);
  registry.registerSigning("observed", sign);
  return { service: new CdnDeliveryService(registry), transform, sign };
}
function deliver(
  service: CdnDeliveryService,
  configuration: CdnConfiguration,
  transform?: ImageTransformOptions,
) {
  const data = { rules: [], configurations: [configuration], objectPath: "a.png" };
  return service.resolve(file, data, { transform });
}

test("SC-h6f3 a delivery reports the selected profile and the final URL", async () => {
  const { service, transform, sign } = observed();
  const result = await deliver(service, observedProfile);
  expect(result).toMatchObject({
    originUrl: file.url,
    configuration: { id: "cdn" },
    routingRule: null,
    fallback: false,
    userErrors: [],
  });
  const url = new URL(result.url);
  expect(url.origin).toBe("https://cdn.test");
  expect(url.searchParams.get("signed")).toBe("1");
  expect(transform).toHaveBeenCalledTimes(1);
  expect(sign).toHaveBeenCalledTimes(1);
});
test("SC-z1b8 a missing or failing adapter falls back without its reason", async () => {
  const failing = observed();
  failing.transform.mockImplementation(() => {
    throw new Error("credentials " + secret);
  });
  const signing = observed();
  signing.sign.mockImplementation(() => {
    throw new Error("credentials " + secret);
  });
  const missing = new CdnDeliveryService(new CdnAdapterRegistry());
  for (const [service, code] of [
    [missing, "TRANSFORM_ADAPTER_UNAVAILABLE"],
    [failing.service, "TRANSFORM_ADAPTER_FAILED"],
    [signing.service, "SIGNING_ADAPTER_FAILED"],
  ] as const) {
    const result = await deliver(service, observedProfile);
    expect(result).toMatchObject({ url: file.url, fallback: true, userErrors: [{ code }] });
    expect(JSON.stringify(result.userErrors)).not.toMatch(/vault|credentials/);
  }
  expect(failing.sign).not.toHaveBeenCalled();
});
test("SC-v9e1 SC-h3x8 every violated constraint is reported in order before the adapters", async () => {
  const { service, transform, sign } = observed();
  const limited = {
    ...observedProfile,
    transformConfig: { maxQuality: 80, allowedFormats: ["webp"] },
  } as CdnConfiguration;
  const result = await deliver(service, limited, { quality: 90, preferredContentType: "PNG" });
  expect(result).toMatchObject({ url: file.url, originUrl: file.url, fallback: true });
  expect(result.userErrors).toEqual([
    {
      field: ["transform", "quality"],
      code: "TRANSFORM_OUT_OF_RANGE",
      message: "quality is outside the configured range",
    },
    {
      field: ["transform", "preferredContentType"],
      code: "TRANSFORM_VALUE_NOT_ALLOWED",
      message: "preferredContentType is not allowed by the selected CDN configuration",
    },
  ]);
  expect(transform).not.toHaveBeenCalled();
  expect(sign).not.toHaveBeenCalled();
});

const byRules = (rules: object[], country?: string) =>
  delivery.resolve(
    { ...file, mediaType: "IMAGE", ext: "jpg", mimeType: "image/jpeg", sizeBytes: 10 } as File,
    {
      objectPath: "a.png",
      configurations: [
        { ...profile, id: "default" },
        { ...profile, id: "routed", isDefault: false },
      ],
      rules: rules.map((rule) => ({
        enabled: true,
        assetGroupId: "group",
        cdnConfigurationId: "routed",
        transformOverrides: {},
        ...rule,
      })) as CdnRoutingRule[],
    },
    { country },
  );
test("SC-f4a7 SC-q1b7 conditions match in canonical form, and an unknown country matches none", async () => {
  const rule = { conditions: { countries: ["ua"], extensions: [".JPG"], mimeTypes: ["image/*"] } };
  expect((await byRules([rule], "ua")).configuration?.id).toBe("routed");
  for (const country of ["UKR", "U1", "", undefined]) {
    expect(await byRules([rule], country)).toMatchObject({
      configuration: { id: "default" },
      routingRule: null,
      userErrors: [],
    });
  }
});
test("SC-n6u1 a stored rule with invalid conditions is skipped", async () => {
  const invalid = [{ cities: ["Kyiv"] }, { countries: "UA" }, { minSizeBytes: 2, maxSizeBytes: 1 }];
  const rules = invalid.map((conditions, index) => ({ id: `invalid-${index}`, conditions }));
  expect((await byRules(rules, "UA")).configuration?.id).toBe("default");
  const next = await byRules([...rules, { id: "next", conditions: {} }], "UA");
  expect(next).toMatchObject({ routingRule: { id: "next" }, fallback: false, userErrors: [] });
});

test("SC-r7u5 SC-z7b4 a private file gets a signed URL without the public CDN", async () => {
  const sign = jest.fn(async (ttl: number) => `https://storage.test/object?ttl=${ttl}`);
  const data = { rules: [], configurations: [profile], objectPath: "a.png", sign };
  const secretFile = { ...file, access: "PRIVATE", url: null } as File;
  expect(await delivery.resolve(secretFile, data)).toEqual({
    url: "https://storage.test/object?ttl=300",
    originUrl: null,
    configuration: null,
    routingRule: null,
    fallback: false,
    userErrors: [],
  });
  const expiring = (ms: number) => ({
    ...secretFile,
    expiresAt: new Date(Date.now() + ms).toISOString(),
  });
  await delivery.resolve(expiring(60_000), data);
  expect(sign.mock.lastCall![0]).toBeLessThanOrEqual(60);
  await expect(delivery.resolve(expiring(-1), data)).rejects.toThrow("Media origin unavailable");
  await expect(delivery.resolve(secretFile, { ...data, sign: undefined })).rejects.toThrow();
  expect(sign).toHaveBeenCalledTimes(2);
});

test("SC-cc7j SC-cc7k a template uses each supported placeholder safely", async () => {
  const template = "{baseUrl}/{pathPrefix}{objectPath}?fit={fit}&{query}";
  const configuration = {
    ...profile,
    baseUrl: "https://cdn.test/base",
    urlTemplate: template,
    transformConfig: { valueMap: { fit: { COVER: "fill&token=1" } } },
  } as CdnConfiguration;
  const { url, fallback } = await resolve(configuration);
  expect(fallback).toBe(false);
  expect(new URL(url).pathname).toBe("/base/img/a%20b.png");
  expect(new URL(url).searchParams.getAll("token")).toEqual([]);
  for (const urlTemplate of [
    template + "&t={token}",
    template + "{objectPath}",
    "{baseUrl}/{{objectPath}}",
    "{baseUrl}/{objectPath}?w={width",
    "{baseUrl}/{objectPath}#a",
    "https://user@cdn.test/{objectPath}",
    "{baseUrl}/image.png",
  ]) {
    expect(delivery.validateConfiguration({ ...configuration, urlTemplate })).toMatchObject([
      { code: "INVALID_URL_TEMPLATE", field: ["urlTemplate"] },
    ]);
  }
});
