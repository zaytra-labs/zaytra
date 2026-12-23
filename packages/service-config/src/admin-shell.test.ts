import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  getAdminShellConfig,
  parseAdminAuthConfig,
  parseOpsAuthConfig,
  sameHost,
} from "./admin-shell.js";
import { randomBytes } from "node:crypto";
import { AdminConfigSchema } from "./schema.js";

let projectDir: string;
const savedEnv = { ...process.env };

beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), "zaytra-admin-shell-"));
  writeFileSync(join(projectDir, "package.json"), "{}");
  process.env.CONFIG_FILE = join(projectDir, "zaytra.yml");
});

afterEach(() => {
  process.env = { ...savedEnv };
  rmSync(projectDir, { recursive: true, force: true });
});

describe("getAdminShellConfig", () => {
  it("accepts split public and internal endpoints and independent versioned cookie keys", () => {
    const admin = AdminConfigSchema.parse({
      enabled: true,
      public_base_url: "https://admin.example.test",
      graphql: { upstream_url: "http://gateway/graphql" },
      auth: {
        issuer: "https://login.example.test/auth/platform",
        internal_url: "http://iam:10010",
        resource: "urn:zaytra:admin",
        client_id: "zaytra-admin",
      },
    });
    const key = randomBytes(32);
    const env = {
      ADMIN_AUTH_CLIENT_SECRET: randomBytes(32).toString("base64url"),
      ADMIN_AUTH_ACTIVE_COOKIE_KID: "current",
      ADMIN_AUTH_COOKIE_KEYS: JSON.stringify({
        current: key.toString("base64"),
        previous: randomBytes(32).toString("base64"),
      }),
    };
    const shell = { global: { environment: "production" as const }, admin };
    const client = parseAdminAuthConfig(shell, env);
    assert.equal(client.cookieKeys.size, 2);
    assert.equal(client.internalUrl, "http://iam:10010");
    assert.equal(client.origin, admin.public_base_url);
    assert.equal(client.issuer, admin.auth?.issuer);
    assert.equal(client.clientIpHeader, undefined);
    const integrated = { ...env, ZAYTRA_ADMIN_INGRESS: "1" };
    assert.equal(parseAdminAuthConfig(shell, integrated).clientIpHeader, "x-zaytra-client-ip");
    const external = {
      ...shell,
      admin: { ...admin, auth: { ...admin.auth!, client_ip_header: "x-forwarded-for" as const } },
    };
    for (const deployment of [env, integrated]) {
      assert.equal(parseAdminAuthConfig(external, deployment).clientIpHeader, "x-forwarded-for");
    }
    for (const invalid of [
      { ADMIN_AUTH_CLIENT_SECRET: key.toString("base64url") },
      { ADMIN_AUTH_ACTIVE_COOKIE_KID: "absent" },
      { ADMIN_AUTH_COOKIE_KEYS: "malformed" },
    ]) {
      assert.throws(
        () => parseAdminAuthConfig(shell, { ...env, ...invalid }),
        /^Error: Invalid Admin origin, platform issuer, OAuth client or cookie key configuration$/,
      );
    }
    for (const issuer of [
      "http://localhost/auth/platform",
      "https://iam/auth/applications/id",
      "https://iam/auth/ops",
      "https://iam/auth/platform?q=1",
    ]) {
      assert.throws(
        () =>
          parseAdminAuthConfig(
            { ...shell, admin: { ...admin, auth: { ...admin.auth!, issuer } } },
            env,
          ),
        /Invalid Admin/,
      );
    }
  });
  it("configures the Ops console only on its own hostname with independent credentials", () => {
    const admin = AdminConfigSchema.parse({
      enabled: true,
      public_base_url: "https://admin.example.test",
      graphql: { upstream_url: "http://gateway/graphql" },
      auth: {
        issuer: "https://login.example.test/auth/platform",
        internal_url: "http://iam:10010",
        resource: "urn:zaytra:admin",
        client_id: "zaytra-admin",
      },
      ops: {
        public_base_url: "https://ops.example.test",
        issuer: "https://login.example.test/auth/ops",
      },
    });
    const adminKey = randomBytes(32).toString("base64");
    const env = {
      ADMIN_AUTH_CLIENT_SECRET: randomBytes(32).toString("base64url"),
      ADMIN_AUTH_ACTIVE_COOKIE_KID: "current",
      ADMIN_AUTH_COOKIE_KEYS: JSON.stringify({ current: adminKey }),
      OPS_AUTH_CLIENT_SECRET: randomBytes(32).toString("base64url"),
      OPS_AUTH_ACTIVE_COOKIE_KID: "ops",
      OPS_AUTH_COOKIE_KEYS: JSON.stringify({ ops: randomBytes(32).toString("base64") }),
      OPS_GATEWAY_TOKEN: randomBytes(32).toString("base64url"),
    };
    const shell = { global: { environment: "production" as const }, admin };
    const tenant = parseAdminAuthConfig(shell, env);
    const ops = parseOpsAuthConfig(shell, env, tenant, "/project");
    assert.equal(ops?.clientId, "zaytra-ops");
    assert.equal(ops?.resource, "urn:zaytra:ops");
    assert.equal(ops?.origin, "https://ops.example.test");
    assert.equal(ops?.internalUrl, "http://iam:10010");
    assert.equal(ops?.routesFile, "/project/.zaytra/build/ops-routes.json");
    const withoutOps = { ...shell, admin: { ...admin, ops: undefined } };
    assert.equal(parseOpsAuthConfig(withoutOps, env, tenant, "/project"), null);
    for (const [change, override] of [
      [{ public_base_url: "https://admin.example.test:8443" }, {}],
      [{ public_base_url: "http://ops.example.test" }, {}],
      [{ issuer: "https://login.example.test/auth/platform" }, {}],
      [{ issuer: "https://other.example.test/auth/ops" }, {}],
      [{}, { OPS_AUTH_CLIENT_SECRET: env.ADMIN_AUTH_CLIENT_SECRET }],
      [{}, { OPS_AUTH_COOKIE_KEYS: JSON.stringify({ ops: adminKey }) }],
      [{}, { OPS_AUTH_ACTIVE_COOKIE_KID: "absent" }],
      [{}, { OPS_GATEWAY_TOKEN: "short" }],
      [{}, { OPS_GATEWAY_TOKEN: env.OPS_AUTH_CLIENT_SECRET }],
      [{}, { OPS_GATEWAY_TOKEN: env.ADMIN_AUTH_CLIENT_SECRET }],
      [
        {},
        {
          OPS_AUTH_COOKIE_KEYS: JSON.stringify({
            ops: Buffer.from(env.OPS_GATEWAY_TOKEN, "base64url").toString("base64"),
          }),
        },
      ],
      [
        {},
        {
          OPS_AUTH_COOKIE_KEYS: JSON.stringify({
            ops: Buffer.from(env.ADMIN_AUTH_CLIENT_SECRET, "base64url").toString("base64"),
          }),
        },
      ],
    ] as const) {
      assert.throws(
        () =>
          parseOpsAuthConfig(
            { ...shell, admin: { ...admin, ops: { ...admin.ops!, ...change } } },
            { ...env, ...override },
            tenant,
            "/project",
          ),
        /^Error: Invalid Ops origin, issuer, OAuth client, cookie key or gateway token configuration$/,
      );
    }
  });
  // Module cache: there is a single configuration file in the test process.
  it("validates only global.environment, admin and observability", () => {
    writeFileSync(
      join(projectDir, "zaytra.yml"),
      [
        "global:",
        "  environment: production",
        "observability:",
        "  enabled: false",
        "admin:",
        "  enabled: true",
        "  graphql:",
        "    upstream_url: http://127.0.0.1:4001/graphql",
        "  branding:",
        "    product_name: Acme",
        // Sections the shell does not read: service env is not set in the admin container.
        "workflows:",
        "  dbos_database_url: ${DBOS_DATABASE_URL:-}",
        "database:",
        "  port: ${PGPORT}",
        "services:",
        "  apps:",
        "    public_http:",
        "      public_base_url: ${APPS_PUBLIC_BASE_URL_NOT_SET}",
        "",
      ].join("\n"),
    );
    const config = getAdminShellConfig();
    assert.equal(config.global.environment, "production");
    assert.equal(config.admin?.branding.product_name, "Acme");
    assert.deepEqual(config.devAssetOrigins, []);

    process.env.ZAYTRA_ADMIN_DEV = "1";
    mkdirSync(join(projectDir, ".zaytra/build/admin"), { recursive: true });
    writeFileSync(
      join(projectDir, ".zaytra/build/admin/extensions.dev.json"),
      JSON.stringify({
        version: 1,
        extensions: [{ remote: { manifestUrl: "http://localhost:3201/billing/mf-manifest.json" } }],
      }),
    );
    assert.deepEqual(getAdminShellConfig().devAssetOrigins, ["http://localhost:3201"]);
  });
});

describe("sameHost", () => {
  it("SC-o9c1 recognizes every spelling of the configured host and nothing else", () => {
    const origin = "https://ops.example.test";
    for (const host of [
      "ops.example.test",
      "OPS.Example.TEST",
      "ops.example.test.",
      "ops.example.test:443",
    ]) {
      assert.equal(sameHost(host, origin), true, host);
    }
    for (const host of [
      "ops.example.test:8443",
      "admin.example.test",
      "user@ops.example.test",
      "ops.example.test/x",
      "",
      null,
    ]) {
      assert.equal(sameHost(host, origin), false, String(host));
    }
    assert.equal(sameHost("127.0.0.1:8080", "http://127.0.0.1:8080"), true);
    assert.equal(sameHost("127.0.0.1", "http://127.0.0.1:8080"), false);
  });
});
