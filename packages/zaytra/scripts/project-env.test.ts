import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { loadProjectEnv } from "../src/bin/project-env.js";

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
