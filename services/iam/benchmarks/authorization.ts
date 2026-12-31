/** PostgreSQL 18 comparison of archived L1 and the current IAM code. See README.md. */
import "reflect-metadata";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { cpus, totalmem } from "node:os";
import { resolve } from "node:path";
import { generateKeyPairSync } from "node:crypto";
import { Pool, type QueryConfig, type QueryResult } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { Enforcer } from "casbin";
import { v5 } from "uuid";
import { runner } from "node-pg-migrate";
import { snapshotRbacCatalog, type ResourceName } from "@zaytra/rbac";
import { TransactionManager } from "@zaytra/service-runtime";
import { AdminContextSigner } from "../../../infra/federation/plugins/admin-context/AdminContextSigner.js";
import { AuthorizationPolicy } from "../src/authorization/AuthorizationPolicy.js";
import type { AuthorizationRead } from "../src/authorization/authorizationSnapshot.js";
import { createEvaluator, type Check } from "../src/casbin/CasbinEvaluator.js";
import type { Database } from "../src/infrastructure/db/database.js";
import type { IamKernelServices } from "../src/kernel/types.js";
import { AuthorizationStateReader } from "../src/repositories/authorization/AuthorizationStateReader.js";
import * as schema from "../src/repositories/models/index.js";
import { AuthorizeScript } from "../src/scripts/organization/AuthorizeScript.js";
import { BatchAuthorizeScript } from "../src/scripts/organization/BatchAuthorizeScript.js";

const connectionString = process.env.IAM_RBAC_BENCH_DATABASE_URL;
const archive = process.env.IAM_RBAC_BASELINE;
const warmups = 20,
  samples = 100,
  seed = "iam-rbac-comparison-v1";
const catalog = snapshotRbacCatalog();
const id = (name: string) => v5(`${seed}:${name}`, v5.URL);
const grants = catalog
  .resources("project")
  .filter(([key]) => key !== "project.apps")
  .flatMap(([resource, definition]) => definition.actions.map((action) => ({ resource, action })));
assert(grants.length >= 15);
if (!connectionString || !archive) {
  throw new Error("Missing benchmark database or baseline archive");
}
const pool = new Pool({ connectionString, max: 6 });
const info = (
  await pool.query("SELECT current_database() AS name,current_setting('server_version') AS version")
).rows[0];
assert.equal(info.name, "zaytra_iam_rbac_bench");
assert.match(info.version, /^18\./);
const imported = (file: string) => import(resolve(archive, "services/iam/dist", file + ".js"));
const [
  { CasbinService },
  { OrganizationRepository },
  { ProjectRepository },
  { UserRepository },
  { AuthorizeScript: OldAuthorize },
  { BatchAuthorizeScript: OldBatch },
] = await Promise.all(
  [
    "casbin/CasbinService",
    "repositories/organization/OrganizationRepository",
    "repositories/project/ProjectRepository",
    "repositories/user/UserRepository",
    "scripts/organization/AuthorizeScript",
    "scripts/organization/BatchAuthorizeScript",
  ].map(imported),
);

type Raw = { query: QueryConfig; params: unknown[]; result: QueryResult };
const capture = new Map<string, Raw>();
let recording = false,
  replay = false,
  queries = 0;
const client = Object.create(pool) as Pool;
client.query = (async (query: QueryConfig, params: unknown[]) => {
  if (replay) {
    const raw = capture.get(query.text);
    assert(raw);
    return raw.result;
  }
  queries++;
  const result = await pool.query(query, params);
  if (recording) {
    capture.set(query.text, { query, params, result });
  }
  return result;
}) as Pool["query"];
const db: Database = drizzle(client, { schema });
const tx = TransactionManager.forService("iam", db);
const reader = new AuthorizationStateReader(db, tx);
const logger = { error() {} };
const current = {
  repository: { txManager: tx, authorization: reader },
  logger,
} as unknown as IamKernelServices;
const oldModel = new CasbinService(db, tx);
const baseline = {
  repository: {
    txManager: tx,
    casbin: oldModel,
    organization: new OrganizationRepository(db, tx),
    project: new ProjectRepository(db, tx),
    user: new UserRepository(db, {}, {}, tx),
  },
  logger,
};
const oldSingle: AuthorizeScript = new OldAuthorize(baseline);
const oldBatch: BatchAuthorizeScript = new OldBatch(baseline);
const nextSingle = new AuthorizeScript(current),
  nextBatch = new BatchAuthorizeScript(current);
const emit = (value: unknown) => process.stdout.write(JSON.stringify(value) + "\n");

const indexes = (count: number) => Array.from({ length: count }, (_, i) => i);
function fixture(count: number, permissions: number, split: boolean, projection = false) {
  const name = projection ? "SC-rb16" : `${count}-${permissions}-${split ? "multi" : "shared"}`;
  const organizationId = id(name);
  const projects = indexes(split ? 5 : 1).map((i) => id(`${name}-project-${i}`));
  const roles = indexes(split ? 10 : 1).map((i) => ({
    organizationId,
    id: id(`${name}-role-${i}`),
    domain: `project:${projects[i % projects.length]}` as const,
    name: projection ? "viewer" : `role-${i}`,
    isSystem: projection,
  }));
  const assignments = indexes(count).map((i) => {
    const role = roles[i % roles.length]!;
    return {
      organizationId,
      userId: id(`${name}-user-${i}`),
      id: id(`${name}-assignment-${i}`),
      domain: role.domain,
      roleId: role.id,
    };
  });
  return { name, count, organizationId, projects, roles, assignments, permissions, projection };
}
type Fixture = ReturnType<typeof fixture>;
const fixtures = [1, 100, 1000].flatMap((count) =>
  [1, 5, 15].flatMap((size) =>
    (count === 1 ? [false] : [false, true]).map((split) => fixture(count, size, split)),
  ),
);
const union = fixture(1, 0, false, true);

async function seedData() {
  await runner({
    databaseUrl: connectionString!,
    dir: resolve("migrations/domains/**/*.sql"),
    useGlob: true,
    direction: "up",
    migrationsTable: "pgmigrations",
    migrationsSchema: "iam",
    createMigrationsSchema: true,
    singleTransaction: false,
    checkOrder: true,
    log: () => {},
  });
  await drizzle(pool, { schema }).transaction(async (connection) => {
    for (const f of [...fixtures, union]) {
      const { organizationId, projects, roles, assignments } = f;
      await connection
        .insert(schema.organization)
        .values({ id: organizationId, name: organizationId, displayName: organizationId });
      await connection
        .insert(schema.project)
        .values(projects.map((id) => ({ id, organizationId, name: id, displayName: id })));
      await connection.insert(schema.user).values(
        assignments.map(({ userId }) => ({
          id: userId,
          email: userId + "@example.test",
          name: userId,
        })),
      );
      await connection
        .insert(schema.organizationMember)
        .values(assignments.map(({ userId }) => ({ organizationId, userId })));
      await connection.insert(schema.role).values(roles);
      if (f.permissions) {
        await connection
          .insert(schema.rolePermission)
          .values(
            roles.flatMap(({ id: roleId }) =>
              grants.slice(0, f.permissions).map((grant) => ({ roleId, organizationId, ...grant })),
            ),
          );
      }
      await connection.insert(schema.userRole).values(assignments);
      if (f.projection) {
        const roleId = id("org-admin");
        await connection
          .insert(schema.role)
          .values({ id: roleId, organizationId, domain: "org", name: "admin", isSystem: true });
        await connection
          .insert(schema.userRole)
          .values({ organizationId, userId: assignments[0]!.userId, roleId, domain: "org" });
      }
    }
  });
  for (const table of [
    "organization",
    "project",
    "user",
    "organization_member",
    "role",
    "role_permission",
    "user_role",
  ]) {
    await pool.query(`ANALYZE iam."${table}"`);
  }
}

async function measure<T>(
  operation: () => Promise<T>,
  check: (value: T) => void,
  checks = 1,
  heap = false,
) {
  const elapsed: number[] = [],
    growth: number[] = [];
  let first = 0,
    sql = 0;
  for (let i = -1 - warmups; i < samples; i++) {
    queries = 0;
    const before = heap ? process.memoryUsage().heapUsed : 0;
    const start = performance.now();
    const result = await operation();
    const ms = performance.now() - start;
    const bytes = heap ? process.memoryUsage().heapUsed - before : 0;
    check(result);
    if (i === -1 - warmups) {
      first = ms;
      sql = queries;
    } else {
      assert.equal(queries, sql);
    }
    if (i >= 0) {
      elapsed.push(ms);
      if (heap) {
        growth.push(bytes);
      }
    }
  }
  const sorted = elapsed.toSorted((a, b) => a - b);
  const median = (sorted[49]! + sorted[50]!) / 2;
  const heapMedian = heap ? growth.sort((a, b) => a - b)[49] : undefined;
  return {
    first,
    median,
    p95: sorted[94],
    perSecond: (checks * 1000 * samples) / elapsed.reduce((n, x) => n + x, 0),
    sql,
    heapMedian,
    elapsed,
  };
}

function input(f: Fixture, n: number) {
  const requests = indexes(n).map((i) => {
    // The last position duplicates the first. A miss is a legal, ungranted resource.
    const pos = i === n - 1 ? 0 : i;
    const { userId, domain } = f.assignments[pos % f.count]!;
    const requested = pos % 2 ? "project.apps" : grants[0]!.resource;
    return {
      userId,
      domain,
      resource: (f.projection ? "project.profile" : requested) as ResourceName,
      action: f.projection ? ("write" as const) : ("read" as const),
    };
  });
  const expected = indexes(n).map((i) => i === n - 1 || i % 2 === 0);
  const checks: Check[] = requests.map(({ userId, domain, resource, action }) => ({
    userId,
    request: {
      scope: { kind: "project", organizationId: f.organizationId, projectId: domain.slice(8) },
      resource,
      action,
    },
  }));
  const read: AuthorizationRead = {
    tenant: { kind: "organizationId", organizationId: f.organizationId },
    pairs: requests.map(({ userId, domain }) => ({ userId, domain })),
  };
  return { requests, expected, checks, read };
}

async function scripts(f: Fixture, n: number, old: boolean) {
  const { organizationId } = f;
  const { requests, expected } = input(f, n);
  const single = old ? oldSingle : nextSingle;
  const batch = old ? oldBatch : nextBatch;
  const verify = (value: boolean[]) =>
    assert.deepEqual(value, old && f.projection ? [false] : expected);
  const series = await measure(
    async () => {
      const result = [];
      for (const { userId, ...tuple } of requests) {
        result.push((await single.run({ subject: userId, organizationId, ...tuple })).allowed);
      }
      return result;
    },
    verify,
    n,
  );
  const together = await measure(
    async () => (await batch.run({ organizationId, requests })).results,
    verify,
    n,
  );
  return { series, batch: together };
}

async function phases(f: Fixture, n: number) {
  const { read, checks, expected, requests } = input(f, n);
  const oldTuples = requests.map((r) => ["user:" + r.userId, r.domain, r.resource, r.action]);
  const answers = (value: readonly boolean[]) => assert.deepEqual(value, expected);
  const get = () => reader.readCurrent(read);
  capture.clear();
  recording = true;
  const state = await get();
  recording = false;
  assert.equal(state.kind, "ready");
  const { snapshot } = state;
  assert.equal(capture.size, 1);
  const [{ query, params, result }] = [...capture.values()];
  const explain = await pool.query("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + query.text, params);
  const sql = await measure(
    async () => {
      queries++;
      return pool.query(query, params);
    },
    (r) => assert.equal(r.rowCount, 1),
  );
  replay = true;
  const decode = await measure(get, (r) => assert.deepEqual(r, state));
  replay = false;
  const evaluator = await createEvaluator(snapshot, catalog);
  answers(await evaluator.allowsMany(checks));
  const build = await measure(
    () => createEvaluator(snapshot, catalog),
    (v) => assert(v),
    1,
    true,
  );
  const evaluate = await measure(() => evaluator.allowsMany(checks), answers, n);
  const next = {
    sql,
    decode,
    build,
    evaluate,
    rows: snapshot.assignments.length,
    bytes: Buffer.byteLength(JSON.stringify(result.rows)),
    explain: explain.rows[0]["QUERY PLAN"][0],
  };

  capture.clear();
  recording = true;
  const old = await oldModel.getEnforcer(f.organizationId);
  recording = false;
  answers(await old.batchEnforce(oldTuples));
  const captured = [...capture.values()];
  assert.equal(captured.length, 3);
  const raw = await measure(
    async () => {
      queries += captured.length;
      return Promise.all(captured.map(({ query, params }) => pool.query(query, params)));
    },
    (r) => assert.equal(r.length, 3),
  );
  replay = true;
  const construct = await measure(
    () => oldModel.getEnforcer(f.organizationId),
    (v) => assert(v),
    1,
    true,
  );
  replay = false;
  const ready = await measure<boolean[]>(() => old.batchEnforce(oldTuples), answers, n);
  const previous = {
    sql: raw,
    build: construct,
    evaluate: ready,
    rows: f.count,
    bytes: captured.reduce(
      (t, { result }) => t + Buffer.byteLength(JSON.stringify(result.rows)),
      0,
    ),
  };
  return { next, previous };
}

/** Observe Casbin only inside this benchmark process. Both loads use the production projection. */
async function links(f: Fixture, individual: boolean) {
  const { read, checks, expected } = input(f, 1000);
  const state = await reader.readCurrent({
    ...read,
    pairs: f.assignments.map(({ domain, userId }) => ({ domain, userId })),
  });
  assert.equal(state.kind, "ready");
  assert.equal(state.snapshot.assignments.length, 1000);
  const proto = Enforcer.prototype;
  const original = {
    links: proto.buildIncrementalRoleLinks,
    p: proto.addPolicies,
    g: proto.addNamedGroupingPolicies,
  };
  const calls = { g: 0, g2: 0 };
  try {
    if (individual) {
      proto.addPolicies = async function (rules) {
        for (const row of rules) {
          if (!(await this.addPolicy(...row))) {
            return false;
          }
        }
        return true;
      };
      proto.addNamedGroupingPolicies = async function (type, rules) {
        for (const row of rules) {
          if (!(await this.addNamedGroupingPolicy(type, ...row))) {
            return false;
          }
        }
        return true;
      };
    }
    proto.buildIncrementalRoleLinks = async function (op, type, rules) {
      if (type === "g" || type === "g2") {
        calls[type]++;
      }
      return original.links.call(this, op, type, rules);
    };
    const load = () => createEvaluator(state.snapshot, catalog);
    const evaluator = await load();
    proto.buildIncrementalRoleLinks = original.links;
    assert.deepEqual(calls, individual ? { g: 1000, g2: 2 } : { g: 1, g2: 1 });
    assert.deepEqual(await evaluator.allowsMany(checks.slice(0, 10)), expected.slice(0, 10));
    const build = await measure(load, (v) => assert(v), 1, true);
    return { calls, build };
  } finally {
    proto.buildIncrementalRoleLinks = original.links;
    proto.addPolicies = original.p;
    proto.addNamedGroupingPolicies = original.g;
  }
}

async function contextSize() {
  const { read } = input(union, 1);
  const result = await reader.readCurrent(read);
  assert.equal(result.kind, "ready");
  const project = result.snapshot.projects[0]!;
  const user = union.assignments[0]!.userId;
  const permissions = await new AuthorizationPolicy(result.snapshot, catalog).permissionsFor(
    user,
    project.id,
  );
  const unique = new Set(permissions.map((p) => JSON.stringify([p.domain, p.resource, p.action])));
  assert.equal(unique.size, 53);
  const { privateKey } = generateKeyPairSync("ed25519");
  const signer = new AdminContextSigner(
    "fixture",
    privateKey.export({ format: "pem", type: "pkcs8" }).toString(),
  );
  const length = signer.sign(
    {
      user: { id: user, name: "Member" },
      organizationId: project.organizationId,
      sessionId: id("session"),
      project: {
        id: project.id,
        organizationId: project.organizationId,
        name: project.name,
        displayName: project.displayName,
      },
      permissions,
      isOrganizationOwner: false,
    },
    id("request"),
  ).length;
  return { triples: unique.size, characters: length };
}

try {
  if (process.argv.includes("--seed")) {
    await seedData();
  } else {
    emit({
      type: "metadata",
      seed,
      catalog: catalog.fingerprint,
      baseline: process.env.IAM_RBAC_BASELINE_COMMIT,
      tree: process.env.IAM_RBAC_BENCH_TREE,
      node: process.version,
      casbin: createRequire(import.meta.url)("casbin/package.json").version,
      cpu: cpus()[0]?.model,
      logical: cpus().length,
      memory: totalmem(),
      postgres: info.version,
      concurrency: 1,
      samples,
      warmups,
      pid: process.pid,
      context: await contextSize(),
    });
    const reverse = process.argv.includes("--reverse");
    const run = async (f: Fixture, n: number) => {
      const first = await scripts(f, n, !reverse);
      const second = await scripts(f, n, reverse);
      return { previous: reverse ? second : first, next: reverse ? first : second };
    };
    emit({ type: "projection", ...(await run(union, 1)) });
    for (const f of fixtures) {
      const row = (
        await pool.query(
          `SELECT count(*)::int AS assignments, count(DISTINCT role_id)::int AS roles,
        count(DISTINCT domain)::int AS domains FROM iam.user_role WHERE organization_id=$1`,
          [f.organizationId],
        )
      ).rows[0];
      assert.deepEqual(row, {
        assignments: f.count,
        roles: f.roles.length,
        domains: f.projects.length,
      });
      if (f.count === 1000) {
        emit({
          type: "links",
          fixture: f.name,
          individual: await links(f, true),
          batch: await links(f, false),
        });
      }
      for (const size of [1, 10, 100]) {
        const timings = await run(f, size);
        emit({
          type: "grid",
          fixture: f.name,
          ...row,
          permissions: f.permissions,
          size,
          ...timings,
          phases: await phases(f, size),
        });
      }
    }
  }
} finally {
  await pool.end();
}
