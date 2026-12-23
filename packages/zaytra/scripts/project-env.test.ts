import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { randomBytes } from "node:crypto";
import { childEnvironment, loadProjectEnv } from "../src/bin/project-env.js";

it("loads the project .env without overriding the environment", () => {
  const dir = mkdtempSync(join(tmpdir(), "zaytra-env-"));
  try {
    writeFileSync(
      join(dir, ".env"),
      [
        "ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN='token'",
        'ADMIN_CONTEXT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\\nkey\\n-----END PRIVATE KEY-----\\n"',
        "PGHOST=127.0.0.1",
      ].join("\n"),
    );
    const environment: NodeJS.ProcessEnv = { PGHOST: "db.internal" };
    assert.deepEqual(
      new Set(loadProjectEnv(dir, environment)),
      new Set(["ADMIN_CONTEXT_PRIVATE_KEY", "ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN"]),
    );
    assert.equal(environment.ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN, "token");
    assert.equal(
      environment.ADMIN_CONTEXT_PRIVATE_KEY,
      "-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----\n",
    );
    assert.equal(environment.PGHOST, "db.internal");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("does nothing without a .env file", () => {
  const dir = mkdtempSync(join(tmpdir(), "zaytra-env-"));
  try {
    const environment: NodeJS.ProcessEnv = {};
    assert.deepEqual(loadProjectEnv(dir, environment), []);
    assert.deepEqual(environment, {});
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("SC-7zrh: passes the local cookie key only to Admin and rejects conflicting client settings", () => {
  const dir = mkdtempSync(join(tmpdir(), "zaytra-admin-env-"));
  try {
    const secret = randomBytes(32).toString("base64url");
    const env = { ADMIN_AUTH_CLIENT_SECRET: secret };
    const keys = JSON.stringify({ v1: randomBytes(32).toString("base64") });
    writeFileSync(
      join(dir, ".env.admin"),
      [
        "ADMIN_AUTH_CLIENT_SECRET=" + secret,
        "ADMIN_AUTH_ACTIVE_COOKIE_KID=v1",
        "ADMIN_AUTH_COOKIE_KEYS='" + keys + "'",
        "IGNORED=1",
      ].join("\n"),
    );
    const admin = childEnvironment(
      "admin",
      dir,
      {
        ...env,
        PGPASSWORD: "excluded",
        IAM_APPLICATION_AUTH_ROOT_KEYS: "excluded",
      },
      "development",
    );
    assert.equal(admin.PGPASSWORD, undefined);
    assert.equal(admin.IAM_APPLICATION_AUTH_ROOT_KEYS, undefined);
    assert.ok(admin.ADMIN_AUTH_COOKIE_KEYS === keys);
    assert.equal(admin.IGNORED, undefined);
    for (const deployment of ["staging", "production"] as const) {
      assert.throws(() => childEnvironment("admin", dir, env, deployment), /Invalid Admin/);
      const injected = childEnvironment(
        "admin",
        dir,
        {
          ADMIN_AUTH_CLIENT_SECRET: randomBytes(32).toString("base64url"),
          ADMIN_AUTH_ACTIVE_COOKIE_KID: "release",
          ADMIN_AUTH_COOKIE_KEYS: JSON.stringify({ release: randomBytes(32).toString("base64") }),
          SENTRY_ENABLED: "true",
          SENTRY_TRACES_SAMPLE_RATE: "0.5",
          ZAYTRA_OBSERVABILITY_DETAIL: "standard",
          SENTRY_AUTH_TOKEN: "excluded",
        },
        deployment,
      );
      assert.equal(injected.ADMIN_AUTH_ACTIVE_COOKIE_KID, "release");
      assert.equal(injected.SENTRY_ENABLED, "true");
      assert.equal(injected.SENTRY_TRACES_SAMPLE_RATE, "0.5");
      assert.equal(injected.ZAYTRA_OBSERVABILITY_DETAIL, "standard");
      assert.equal(injected.SENTRY_AUTH_TOKEN, undefined);
    }
    assert.deepEqual(childEnvironment("backend", dir, admin, "development"), env);
    assert.deepEqual(childEnvironment("gateway-admin", dir, admin, "development"), {});
    assert.throws(
      () =>
        childEnvironment("admin", dir, { ADMIN_AUTH_CLIENT_SECRET: "conflicting" }, "development"),
      (error: Error) =>
        /differs/.test(error.message) &&
        !error.message.includes(secret) &&
        !error.message.includes("conflicting"),
    );
    assert.throws(
      () =>
        childEnvironment(
          "admin",
          dir,
          { ...env, ADMIN_AUTH_ACTIVE_COOKIE_KID: "unknown" },
          "development",
        ),
      /Invalid Admin/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("SC-a5px limits operator credentials to the backend and excludes cookie keys from IAM", () => {
  const secret = () => randomBytes(32).toString("base64url");
  const ring = () => JSON.stringify({ v1: randomBytes(32).toString("base64") });
  const env = {
    PGPASSWORD: "excluded",
    ADMIN_PUBLIC_BASE_URL: "https://admin.example.test",
    IAM_PUBLIC_BASE_URL: "https://iam.example.test",
    ZAYTRA_ENVIRONMENT: "production",
    OPS_AUTH_ACTIVE_COOKIE_KID: "v1",
    OPS_AUTH_COOKIE_KEYS: ring(),
    OPS_AUTH_CLIENT_SECRET: secret(),
    OPS_GATEWAY_TOKEN: secret(),
    ADMIN_AUTH_ACTIVE_COOKIE_KID: "v1",
    ADMIN_AUTH_COOKIE_KEYS: ring(),
    ADMIN_AUTH_CLIENT_SECRET: secret(),
  };
  const child = (name: string) => childEnvironment(name, process.cwd(), env, "production");
  assert.equal(child("backend").OPS_GATEWAY_TOKEN, env.OPS_GATEWAY_TOKEN);
  assert.equal(child("backend").OPS_AUTH_CLIENT_SECRET, env.OPS_AUTH_CLIENT_SECRET);
  for (const name of ["admin", "gateway-admin", "backend"]) {
    assert.equal(child(name).OPS_AUTH_COOKIE_KEYS, undefined);
  }
  for (const name of ["admin", "gateway-admin"]) {
    assert.equal(child(name).OPS_GATEWAY_TOKEN, undefined);
    assert.equal(child(name).OPS_AUTH_CLIENT_SECRET, undefined);
  }
});

it("SC-o9c1 gives the Ops shell credentials only to the Admin server that serves the Ops host", () => {
  const secret = () => randomBytes(32).toString("base64url");
  const ring = () => JSON.stringify({ v1: randomBytes(32).toString("base64") });
  const env = {
    PGPASSWORD: "excluded",
    ZAYTRA_ENVIRONMENT: "production",
    OPS_AUTH_ACTIVE_COOKIE_KID: "v1",
    OPS_AUTH_COOKIE_KEYS: ring(),
    OPS_AUTH_CLIENT_SECRET: secret(),
    OPS_AUTH_CALLBACK_URLS: JSON.stringify(["https://ops.example.test/api/auth/callback"]),
    OPS_GATEWAY_TOKEN: secret(),
    ADMIN_AUTH_ACTIVE_COOKIE_KID: "v1",
    ADMIN_AUTH_COOKIE_KEYS: ring(),
    ADMIN_AUTH_CLIENT_SECRET: secret(),
    OPS_PUBLIC_BASE_URL: "https://ops.example.test",
  };
  const shell = childEnvironment("admin", process.cwd(), env, "production", { ops: true });
  // The shell rereads zaytra.yml, so it must resolve the Ops origin the ingress routes to it.
  assert.equal(shell.OPS_PUBLIC_BASE_URL, "https://ops.example.test");
  assert.equal(shell.OPS_AUTH_CLIENT_SECRET, env.OPS_AUTH_CLIENT_SECRET);
  assert.equal(shell.OPS_AUTH_COOKIE_KEYS, env.OPS_AUTH_COOKIE_KEYS);
  assert.equal(shell.OPS_AUTH_ACTIVE_COOKIE_KID, "v1");
  assert.equal(shell.OPS_GATEWAY_TOKEN, env.OPS_GATEWAY_TOKEN);
  assert.equal(shell.OPS_AUTH_CALLBACK_URLS, undefined);
  assert.equal(shell.PGPASSWORD, undefined);
  for (const name of ["gateway-admin", "backend"]) {
    const other = childEnvironment(name, process.cwd(), env, "production", { ops: true });
    assert.equal(other.OPS_AUTH_COOKIE_KEYS, undefined);
    assert.equal(other.OPS_AUTH_ACTIVE_COOKIE_KID, undefined);
  }
  assert.equal(
    childEnvironment("gateway-admin", process.cwd(), env, "production", { ops: true })
      .OPS_GATEWAY_TOKEN,
    undefined,
  );
  for (const invalid of [
    { OPS_GATEWAY_TOKEN: "short" },
    { OPS_AUTH_CLIENT_SECRET: env.ADMIN_AUTH_CLIENT_SECRET },
    { OPS_AUTH_ACTIVE_COOKIE_KID: "absent" },
    { OPS_GATEWAY_TOKEN: env.ADMIN_AUTH_CLIENT_SECRET },
    { OPS_AUTH_COOKIE_KEYS: env.ADMIN_AUTH_COOKIE_KEYS },
    {
      ADMIN_AUTH_COOKIE_KEYS: JSON.stringify({
        v1: Buffer.from(env.OPS_GATEWAY_TOKEN, "base64url").toString("base64"),
      }),
    },
  ]) {
    assert.throws(
      () =>
        childEnvironment("admin", process.cwd(), { ...env, ...invalid }, "production", {
          ops: true,
        }),
      /Invalid Ops client secret, cookie key or gateway token configuration/,
    );
  }
});
