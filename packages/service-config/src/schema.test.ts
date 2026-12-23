import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AdminConfigSchema, ConfigSchema, ServiceConfigSchema } from "./schema.js";

describe("ServiceConfigSchema", () => {
  it("SC-k3pq: rejects the former package key", () => {
    const result = ServiceConfigSchema.safeParse({ package: "@zaytra/media-service" });
    assert.equal(result.success, false);
    assert.deepEqual(result.error?.issues[0]?.path, ["package"]);
  });
});

describe("AdminConfigSchema", () => {
  const admin = { graphql: { upstream_url: "http://127.0.0.1:4001/graphql" } };

  it("without branding and origin yields the default shell look", () => {
    const parsed = AdminConfigSchema.parse(admin);
    assert.deepEqual(parsed.asset_origins, []);
    assert.deepEqual(parsed.branding, { product_name: "Zaytra", theme: {} });
  });

  it("accepts branding with a subset of theme tokens", () => {
    const parsed = AdminConfigSchema.parse({
      ...admin,
      asset_origins: ["https://cdn.example.com"],
      branding: {
        product_name: "Acme",
        logo_url: "/brand/logo.svg",
        favicon_url: "https://cdn.example.com/favicon.ico",
        theme: { color_primary: "#ff5500", border_radius: 4, font_family: "Inter, sans-serif" },
      },
    });
    assert.equal(parsed.branding.product_name, "Acme");
    assert.equal(parsed.branding.theme.color_primary, "#ff5500");
  });

  it("rejects an origin with a path and unknown theme tokens", () => {
    for (const input of [
      { ...admin, asset_origins: ["https://cdn.example.com/modules"] },
      { ...admin, branding: { theme: { colorBgBase: "#000" } } },
      { ...admin, branding: { theme: { color_primary: "red" } } },
      { ...admin, branding: { logo_url: "//evil.example.com/logo.svg" } },
      { ...admin, branding: { theme: { font_family: "x; } body { display: none" } } },
    ]) {
      assert.equal(AdminConfigSchema.safeParse(input).success, false, JSON.stringify(input));
    }
  });
});

describe("ConfigSchema runtime system pool override", () => {
  const config = (systemPool: number) => ({
    observability: {},
    global: { environment: "development", log_level: "info", runtime: "api", instance: "api" },
    services: {},
    runtimes: {
      worker: { services: ["media"], roles: ["worker"], system_database_pool_size: systemPool },
    },
    workflows: {
      dbos_database_url: "postgres://direct",
      dbos_pooled_database_url: "postgres://pooler",
      instance_id: "test",
      app_name: "zaytra",
      execution_version: "1",
      admission_secret: "x".repeat(32),
    },
  });

  it("SC-m0i1 requires a stable workflow deployment independently of the executor name", () => {
    const base = config(32);
    for (const instance of ["worker-a", "worker-b"]) {
      const parsed = ConfigSchema.parse({ ...base, global: { ...base.global, instance } });
      assert.equal(parsed.workflows?.instance_id, "test");
      assert.equal(parsed.global.instance, instance);
    }
    for (const instance_id of [undefined, "", "two words", "a".repeat(129)]) {
      const result = ConfigSchema.safeParse({
        ...base,
        workflows: { ...base.workflows, instance_id },
      });
      assert.equal(result.success, false);
      assert.deepEqual(result.error?.issues[0]?.path, ["workflows", "instance_id"]);
    }
  });

  it("accepts an override that leaves headroom over polling and dispatch", () => {
    const result = ConfigSchema.safeParse(config(32));
    assert.equal(result.success, true, JSON.stringify(result.error?.issues));
  });

  it("rejects an override without headroom", () => {
    const result = ConfigSchema.safeParse(config(8));
    assert.equal(result.success, false);
    assert.deepEqual(result.error?.issues.at(-1)?.path, [
      "runtimes",
      "worker",
      "system_database_pool_size",
    ]);
  });
});
