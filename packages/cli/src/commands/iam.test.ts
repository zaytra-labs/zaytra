import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { bootstrapOwnerFailure, loadOperator, operatorFailure } from "./iam.js";

test("SC-7zrn Owner bootstrap errors distinguish database failures without exposing details", () => {
  const detail = "sensitive-database-detail";
  const failure = (code: string) => Object.assign(new Error(detail), { code });
  const errors = [
    [failure("ECONNREFUSED"), /Cannot connect/],
    [new Error(detail, { cause: failure("28P01") }), /database access denied/],
    [new Error(detail, { cause: failure("42P01") }), /zaytra db migrate/],
    [new Error(detail), /command failed/],
  ] as const;
  for (const [error, expected] of errors) {
    const reported = bootstrapOwnerFailure(error);
    assert.match(reported.message, expected);
    assert.ok(!reported.message.includes(detail));
    assert.equal(reported.cause, undefined);
  }
});

test("SC-rs7e rotation errors name the cause without key material", () => {
  const fallback = "Key rotation failed.";
  const cases = [
    ["IAM root keys unavailable", /JSON map of version/],
    ["Application auth secret could not be decrypted", /cannot be decrypted/],
    ["Application auth secret envelope is invalid", /cannot be decrypted/],
    ["key material 5f2c", /^Key rotation failed\.$/],
  ] as const;
  for (const [message, expected] of cases) {
    const reported = operatorFailure(
      new Error("Query failed", { cause: new Error(message) }),
      fallback,
    );
    assert.match(reported.message, expected);
    assert.equal(reported.cause, undefined);
  }
});

test("SC-rs7e the runtime image runs operator commands from the build without sources", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zaytra-operator-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const buildDir = join(root, ".zaytra/build");
  const dist = join(root, "services/iam/dist");
  await mkdir(buildDir, { recursive: true });
  await mkdir(dist, { recursive: true });
  await writeFile(
    join(dist, "runtime.mjs"),
    "export const loadIamOperator = async () => ({ rotateRootKeys: () => 'built' });",
  );
  const platformManifest = join(buildDir, "platform.json");
  await writeFile(
    platformManifest,
    JSON.stringify({
      version: 1,
      graphql: "graphql",
      services: {
        iam: { entry: "../../services/iam/dist/runtime.mjs", assets: "../../services/iam/dist" },
      },
      apps: {},
    }),
  );
  const operator = await loadOperator({
    root,
    framework: true,
    buildDir,
    platformManifest,
    projectManifest: join(buildDir, "project.json"),
  });
  assert.equal((operator.rotateRootKeys as unknown as () => string)(), "built");
});
