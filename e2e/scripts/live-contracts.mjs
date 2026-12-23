import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";

// Run only against the isolated local environment defined by the fixture.
const endpoints = JSON.parse(await readFile(process.env.E2E_ENDPOINTS, "utf8"));
const update = process.argv.includes("--update");
async function snapshot(name, actual) {
  const path = new URL(`../snapshots/${name}`, import.meta.url);
  if (update) {
    await writeFile(path, actual);
  } else {
    assert.equal(actual, await readFile(path, "utf8"), `Contract changed: ${name}`);
  }
  console.log(`${update ? "Updated" : "Matched"} ${name}`);
}
function stable(value) {
  if (Array.isArray(value)) {
    return value.map(stable);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b, "en"))
        .map(([key, item]) => [key, stable(item)]),
    );
  }
  return value;
}
const manifests = [];
for (const endpoint of endpoints.brokers) {
  const response = await fetch(`${endpoint.url}/internal/broker/v1/manifest`, {
    headers: {
      authorization: `Bearer ${endpoint.token}`,
      "x-zaytra-runtime": endpoint.runtime,
      "x-zaytra-request-id": crypto.randomUUID(),
      "x-zaytra-deadline": String(Date.now() + 10000),
    },
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  manifests.push(body.data);
}
// Runtime name and version are derived from placement; actions/workflows semantics are kept.
const actions = {};
const workflows = new Set();
for (const manifest of manifests) {
  for (const [name, metadata] of Object.entries(manifest.actions)) {
    assert.ok(!Object.hasOwn(actions, name), `Duplicate action ${name}`);
    actions[name] = metadata;
  }
  manifest.workflows.forEach((name) => workflows.add(name));
}
assert.ok(Object.keys(actions).length > 0);
for (const name of [
  "organizationFieldsUpdate",
  "ownershipTransfer",
  "memberInvite",
  "memberRemove",
  "memberRoleChange",
  "memberAccessRemove",
  "assignRole",
  "createRoles",
  "roleCreate",
  "roleUpdate",
  "roleDelete",
]) {
  assert.ok(!workflows.has("iam." + name), "SC-ou50 removed workflow " + name);
  assert.ok(!Object.hasOwn(actions, "iam." + name));
}
for (const name of [
  "organizationUpdate",
  "organizationCreate",
  "organizationDelete",
  "projectCreate",
  "projectUpdate",
  "projectDelete",
])
  assert.ok(workflows.has("iam." + name), name);
await snapshot(
  "broker.json",
  JSON.stringify(stable({ actions, workflows: [...workflows].sort() }), null, 2) + "\n",
);
for (const database of ["business", "zaytra_dbos"]) {
  const dump = execFileSync(
    "docker",
    [
      "exec",
      endpoints.postgres,
      "pg_dump",
      "-U",
      "postgres",
      "--schema-only",
      "--no-owner",
      "--no-privileges",
      endpoints.databases[database],
    ],
    { encoding: "utf8" },
  );
  // pg_dump 18 generates a random restrict key; client/server versions are not part of the schema.
  const normalized = dump
    .split("\n")
    .filter(
      (line) =>
        !/^\\(un)?restrict /.test(line) &&
        !/^-- Dumped (from database|by pg_dump) version /.test(line),
    )
    .join("\n");
  await snapshot(`database-${database}.sql`, normalized);
}
