import { describe, expect, it, jest } from "@jest/globals";
import { setTimeout as delay } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool, PoolClient, QueryConfig } from "pg";
import { v7 } from "uuid";
import { snapshotRbacCatalog } from "@zaytra/rbac";
import { TransactionManager } from "@zaytra/service-runtime";
import { AuthorizationPolicy } from "../../authorization/AuthorizationPolicy.js";
import type {
  AuthorizationRead,
  ReadResult,
  ReadyAuthorization,
} from "../../authorization/authorizationSnapshot.js";
import type { Database } from "../../infrastructure/db/database.js";
import { RoleLoader } from "../../loaders/RoleLoader.js";
import { AuthorizationStateReader } from "../../repositories/authorization/AuthorizationStateReader.js";
import * as schema from "../../repositories/models/index.js";
import { authorize } from "../../services/authorize.js";
import { seed, type Fixture, type storage } from "./rbacStorage.js";

export type StorageSetup = () => { pool: Pool; store: ReturnType<typeof storage> };

function ready(state: ReadResult): ReadyAuthorization {
  if (state.kind !== "ready") {
    throw new Error("Missing test organization");
  }
  return state;
}

function readFor(f: Fixture): AuthorizationRead {
  return {
    tenant: { kind: "organizationId", organizationId: f.org },
    pairs: [{ userId: f.target, domain: f.projectP }],
    roles: [{ kind: "id", organizationId: f.org, roleId: f.op }],
  };
}

async function decisions(f: Fixture, result: ReadResult) {
  const { snapshot } = ready(result);
  const policy = new AuthorizationPolicy(snapshot, snapshotRbacCatalog());
  const checks = (["read", "write", "admin"] as const).map((action) => ({
    userId: f.target,
    request: { scope: f.scope, resource: "project.data" as const, action },
  }));
  const batch = await policy.allowsMany(checks);
  expect(await Promise.all(checks.map((check) => policy.allows(check)))).toEqual(batch);
  return batch;
}

const changes = ["revoke", "grant", "transfer", "close"] as const;
type Change = (typeof changes)[number];

async function applyChange(b: PoolClient, f: Fixture, change: Change) {
  switch (change) {
    case "revoke":
      await b.query("DELETE FROM iam.user_role WHERE id=$1", [f.assignmentId]);
      await b.query("UPDATE iam.role_permission SET action='write' WHERE role_id=$1", [f.op]);
      break;
    case "grant":
      await b.query("UPDATE iam.role_permission SET action='read' WHERE role_id=$1", [f.op]);
      await b.query(
        `INSERT INTO iam.user_role(id,organization_id,user_id,domain,role_id)
        VALUES (uuidv7(), $1, $2, $3, $4)`,
        [f.org, f.target, f.projectP, f.op],
      );
      break;
    case "transfer":
      await b.query(
        "UPDATE iam.organization_member SET is_owner=false WHERE organization_id=$1 AND is_owner",
        [f.org],
      );
      await b.query("UPDATE iam.organization_member SET is_owner=true WHERE id=$1", [f.membership]);
      await b.query(
        `INSERT INTO iam.user_role(id,organization_id,user_id,domain,role_id)
        VALUES (uuidv7(), $1, $2, 'org', $3)`,
        [f.org, f.target, f.admin],
      );
      break;
    case "close":
      await b.query("UPDATE iam.auth_user SET status='blocked' WHERE id=$1", [f.target]);
      await b.query("UPDATE iam.project SET provisioning=true WHERE id=$1", [f.p]);
  }
}

// An intentionally torn two-statement control. Read one half before B, then the
// other after B. Each committed combination is absent from both complete states.
async function control(a: PoolClient, f: Fixture, change: Change) {
  const value = async (text: string, id: string) => (await a.query(text, [id])).rows[0]?.value;
  switch (change) {
    case "revoke": {
      const role = await value(
        "SELECT role_id AS value FROM iam.user_role WHERE id=$1",
        f.assignmentId,
      );
      expect(role).toBe(f.op);
      return async () =>
        (await value("SELECT action AS value FROM iam.role_permission WHERE role_id=$1", role)) ===
        "write";
    }
    case "grant": {
      const grant = await value(
        "SELECT action AS value FROM iam.role_permission WHERE role_id=$1",
        f.op,
      );
      expect(grant).toBe("write");
      return async () =>
        (await value("SELECT user_id AS value FROM iam.user_role WHERE role_id=$1", f.op)) ===
        f.target;
    }
    case "transfer": {
      expect(
        await value(
          "SELECT is_owner AS value FROM iam.organization_member WHERE id=$1",
          f.membership,
        ),
      ).toBe(false);
      return async () =>
        (await value(
          "SELECT role_id AS value FROM iam.user_role WHERE user_id=$1 AND domain='org'",
          f.target,
        )) === f.admin;
    }
    case "close": {
      expect(await value("SELECT provisioning AS value FROM iam.project WHERE id=$1", f.p)).toBe(
        false,
      );
      return async () =>
        (await value(
          "SELECT status='blocked' AS value FROM iam.auth_user WHERE id=$1",
          f.target,
        )) === true;
    }
  }
}

async function statementRace(pool: Pool, f: Fixture, change: Change, rollback: boolean) {
  const a = await pool.connect();
  let b: PoolClient | undefined;
  let statement: Promise<ReadResult> | undefined;
  try {
    b = await pool.connect();
    await a.query("SET statement_timeout = '8s'");
    const { pid: waiter } = (await a.query("SELECT pg_backend_pid() AS pid")).rows[0];
    const secondHalf = await control(a, f, change);
    await b.query("BEGIN");
    const { pid: blocker } = (
      await b.query("SELECT pg_backend_pid() AS pid, pg_advisory_xact_lock(4027810)")
    ).rows[0];
    // Run the same reader and decoder. Inject a single blocking CTE only on client A.
    const client = Object.create(a) as PoolClient;
    client.query = ((query: QueryConfig, params: unknown[]) => {
      const text = query.text
        .replace(
          "WITH ready_org AS (",
          "WITH barrier AS MATERIALIZED (SELECT pg_advisory_xact_lock(4027810)), ready_org AS (",
        )
        .replace("FROM iam.organization o", "FROM iam.organization o CROSS JOIN barrier");
      return a.query({ ...query, text }, params);
    }) as PoolClient["query"];
    const db: Database = drizzle(client, { schema });
    const reader = new AuthorizationStateReader(db, TransactionManager.forService("iam", db));
    statement = reader.readCurrent(readFor(f));
    const deadline = Date.now() + 4000;
    for (;;) {
      const event = await Promise.race([
        pool.query("SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS waiting", [blocker, waiter]),
        statement.then(() => {
          throw new Error("Reader skipped the advisory barrier");
        }),
      ]);
      if (event.rows[0].waiting) {
        break;
      }
      if (Date.now() >= deadline) {
        throw new Error("Reader did not reach the PostgreSQL barrier");
      }
      await delay(10);
    }
    await applyChange(b, f, change);
    await b.query(rollback ? "ROLLBACK" : "COMMIT");
    const old = await statement;
    expect(await secondHalf()).toBe(!rollback);
    return old;
  } finally {
    await b?.query("ROLLBACK").catch(() => undefined);
    b?.release();
    await statement?.catch(() => undefined);
    a.release(true);
  }
}

/** The suite registers the returned case, so that its scenario ID stands in its own title. */
export function authorizationReadCases(setup: StorageSetup) {
  async function statementSnapshot(change: (typeof changes)[number], rollback: boolean) {
    const { pool, store } = setup();
    const f = await seed(store.db);
    if (change === "grant") {
      await pool.query("DELETE FROM iam.user_role WHERE id=$1", [f.assignmentId]);
      await pool.query("UPDATE iam.role_permission SET action='write' WHERE role_id=$1", [f.op]);
    }
    const old = await statementRace(pool, f, change, rollback);
    const after = await store.services.repository.authorization.readCurrent(readFor(f));
    const first = change === "grant" ? [false, false, false] : [true, false, false];
    const committed = [
      change === "transfer" || change === "grant",
      change === "transfer",
      change === "transfer",
    ];
    const last = rollback ? first : committed;
    expect(await decisions(f, old)).toEqual(first);
    expect(await decisions(f, after)).toEqual(last);
    for (const state of [old, after]) {
      const changed = state === after && !rollback;
      const { subjects, assignments, projects } = ready(state).snapshot;
      expect(subjects[0]?.membership?.isOwner ?? false).toBe(changed && change === "transfer");
      expect(assignments.some((a) => a.roleId === f.admin)).toBe(changed && change === "transfer");
      expect(projects.length).toBe(changed && change === "close" ? 0 : 1);
    }
  }

  describe("L2 authorization reads", () => {
    it("uses one unmodified statement for mixed keys, selectors, invites and the admin set", async () => {
      const { pool, store } = setup();
      const f = await seed(store.db);
      const reader = store.services.repository.authorization;
      const input: AuthorizationRead = {
        tenant: { kind: "organizationId", organizationId: f.org, organizationName: f.org },
        actorId: f.target,
        pairs: [f.projectQ, f.projectQ, f.projectR].map((domain) => ({ userId: f.target, domain })),
        roles: [
          { kind: "id", organizationId: f.org, roleId: f.viewer },
          { kind: "name", scope: f.scope, name: "operator" },
          { kind: "id", organizationId: f.org, roleId: f.opR },
        ],
        includeOrgAdmins: true,
        invites: [
          {
            position: 6,
            email: ` ${f.foreignOwner.toUpperCase()}@EXAMPLE.TEST `,
            domains: [f.projectP],
          },
          { position: 7, email: "missing@example.test", domains: [] },
        ],
      };
      expect(() => reader.readInTransaction(input)).toThrow("IAM transaction required");
      const spy = jest.spyOn(pool, "query");
      let result: ReadyAuthorization;
      try {
        result = ready(await reader.readCurrent(input));
        expect(spy).toHaveBeenCalledTimes(1);
        const [{ text }] = spy.mock.calls[0] as unknown as [QueryConfig];
        expect(text).toMatch(/^WITH ready_org AS/);
        expect(text).not.toMatch(/;|pg_advisory/);
      } finally {
        spy.mockRestore();
      }
      const { snapshot, invites } = result;
      expect(invites).toEqual([
        { position: 6, userId: f.foreignOwner },
        { position: 7, userId: null },
      ]);
      expect(new Set(snapshot.orgAdminIds)).toEqual(new Set([f.owner, f.second]));
      expect(snapshot.subjects).toHaveLength(2);
      expect(snapshot.subjects.find((s) => s.userId === f.foreignOwner)?.membership).toBeNull();
      expect(snapshot.projects.map((p) => p.id).sort()).toEqual([f.p, f.q].sort());
      expect(snapshot.roles.map((r) => r.roleId).sort()).toEqual([f.op, f.opQ, f.viewer].sort());
      expect(snapshot.assignments.map((a) => a.assignmentId).sort()).toEqual(
        [f.assignmentId, f.qAssignment].sort(),
      );
      expect(snapshot.coverage.pairs).toHaveLength(6);
      expect(snapshot.profile).toBeUndefined();
      expect(Object.isFrozen(snapshot.roles[0])).toBe(true);
      const policy = new AuthorizationPolicy(snapshot, snapshotRbacCatalog());
      expect(policy.role(input.roles![2]!)).toBeNull();
      expect(() => policy.subject(f.owner)).toThrow("coverage");
      expect(await decisions(f, result)).toEqual([true, false, false]);
      const check = {
        userId: f.target,
        domain: f.projectP,
        resource: "project.data",
        action: "read",
      };
      const queries = jest.spyOn(pool, "query");
      try {
        expect(await authorize(reader, { organizationId: "invalid" }, [check])).toEqual([false]);
        expect(await authorize(reader, { organizationId: f.org }, [])).toEqual([]);
        expect(queries).not.toHaveBeenCalled();
        const batch = Array.from({ length: 100 }, (_, i) =>
          i % 2 ? { ...check, domain: f.projectR } : check,
        );
        expect(await authorize(reader, { organizationName: f.org }, batch)).toEqual(
          batch.map((_, i) => !(i % 2)),
        );
        expect(queries).toHaveBeenCalledTimes(1);
      } finally {
        queries.mockRestore();
      }
    });

    it("SC-rb30 normalizes UUIDs before SQL selection, coverage checks and policy lookups", async () => {
      const { store } = setup();
      const f = await seed(store.db);
      const reader = store.services.repository.authorization;
      const organizationId = f.org.toUpperCase();
      const projectId = f.p.toUpperCase();
      const selected = ready(
        await reader.readCurrent({
          tenant: { kind: "projectName", projectName: f.p, organizationId, projectId },
          actorId: f.target,
        }),
      );
      expect(selected.snapshot.projects.map((p) => p.id)).toEqual([f.p]);
      const byId = { kind: "id", organizationId, roleId: f.op.toUpperCase() } as const;
      const byName = {
        kind: "name",
        scope: { kind: "project", organizationId, projectId },
        name: "operator",
      } as const;
      const { snapshot } = ready(
        await reader.readCurrent({
          tenant: { kind: "organizationId", organizationId },
          actorId: f.owner,
          pairs: [{ userId: f.target, domain: `project:${projectId}` }],
          roles: [byId, { ...byId, organizationId: f.org, roleId: f.op }, byName],
        }),
      );
      expect(snapshot.coverage.roleSelectors).toEqual([
        { kind: "id", organizationId: f.org, roleId: f.op },
        { kind: "name", scope: f.scope, name: "operator" },
      ]);
      const policy = new AuthorizationPolicy(snapshot, snapshotRbacCatalog());
      expect(policy.role(byId)?.roleId).toBe(f.op);
      expect(policy.role(byName)?.roleId).toBe(f.op);
      expect(policy.assignment(f.target, f.scope)?.assignmentId).toBe(f.assignmentId);
    });

    it("binds every supplied selection key and reads fresh project fields and parent readiness", async () => {
      const { pool, store } = setup();
      const f = await seed(store.db);
      const reader = store.services.repository.authorization;
      const selected = { kind: "projectName", projectName: f.p } as const;
      const by = (tenant: AuthorizationRead["tenant"]) =>
        reader.readCurrent({ tenant, actorId: f.target });
      expect(
        ready(await by({ kind: "organizationName", organizationName: f.org })).snapshot.projects,
      ).toEqual([]);
      expect(
        await by({ kind: "organizationId", organizationId: f.other, organizationName: f.org }),
      ).toEqual({ kind: "unavailable" });
      expect(await by({ ...selected, organizationId: f.other })).toEqual({ kind: "unavailable" });
      expect(await by({ ...selected, projectId: f.q })).toEqual({ kind: "unavailable" });
      await pool.query(
        "UPDATE iam.project SET status='inactive', display_name='Selected P' WHERE id=$1",
        [f.p],
      );
      expect(ready(await by(selected)).snapshot.projects).toEqual([
        {
          id: f.p,
          organizationId: f.org,
          name: f.p,
          status: "inactive",
          displayName: "Selected P",
        },
      ]);
      const page = () =>
        store.project.getConnection(
          f.org,
          { kind: "project", projectId: f.p },
          { first: 10 },
          { cache: "no-store" },
        );
      expect(await page()).toMatchObject({ totalCount: 1, edges: [{ nodeId: f.p }] });
      await pool.query("UPDATE iam.project SET name=$2 WHERE id=$1", [f.p, v7()]);
      expect(await by(selected)).toEqual({ kind: "unavailable" });
      await pool.query(
        "UPDATE iam.organization SET provisioning=true,lifecycle_state='PROVISIONING' WHERE id=$1",
        [f.org],
      );
      expect(await reader.readCurrent(readFor(f))).toEqual({ kind: "unavailable" });
      expect(await page()).toMatchObject({ totalCount: 0, edges: [] });
    });

    it("SC-rb25 excludes blocked accounts even with surviving memberships and counts unrelated live admins", async () => {
      const { pool, store } = setup();
      const f = await seed(store.db, true);
      await pool.query("UPDATE iam.auth_user SET status='blocked' WHERE id = ANY($1::text[])", [
        [f.target, f.second],
      ]);
      expect(
        (await pool.query("SELECT id FROM iam.user_role WHERE id=$1", [f.assignmentId])).rowCount,
      ).toBe(1);
      const result = await store.services.repository.authorization.readCurrent({
        ...readFor(f),
        includeOrgAdmins: true,
      });
      expect(ready(result).snapshot).toMatchObject({
        subjects: [],
        assignments: [],
        orgAdminIds: [f.owner],
      });
      expect(await decisions(f, result)).toEqual([false, false, false]);
    });

    it("SC-rb28 batches unassigned roles, exact IDs, same-name roles and domain lists into a single statement", async () => {
      const { pool, store } = setup();
      const f = await seed(store.db);
      await pool.query(
        "UPDATE iam.role SET display_name='P operator',description='scope P' WHERE id=$1",
        [f.op],
      );
      const loader = new RoleLoader(store.services.repository, f.org);
      const key = { organizationId: f.org, domain: f.projectP, name: "operator" };
      const spy = jest.spyOn(pool, "query");
      try {
        expect(await store.role.readRoleViews([])).toEqual([]);
        expect(await loader.role.load({ ...key, organizationId: f.other })).toBeNull();
        expect(spy).not.toHaveBeenCalled();
        const [p, q, unassigned, wrong, list, ...repeated] = await Promise.all([
          loader.role.load(key),
          loader.role.load({ ...key, domain: f.projectQ }),
          loader.role.load({ ...key, name: "viewer", roleId: f.viewer }),
          loader.role.load({ ...key, roleId: f.opQ }),
          loader.rolesByDomain.load(key),
          ...Array.from({ length: 100 }, () => loader.role.load(key)),
        ] as const);
        expect(p).toMatchObject({
          id: f.op,
          displayName: "P operator",
          description: "scope P",
          permissions: [{ resource: "project.data", actions: ["read"] }],
        });
        expect(q).toMatchObject({
          id: f.opQ,
          permissions: [{ resource: "project.data", actions: ["write"] }],
        });
        expect(unassigned).toMatchObject({ id: f.viewer, isSystem: true });
        expect(unassigned!.permissions.length).toBeGreaterThan(0);
        expect(wrong).toBeNull();
        expect(list.map((r) => r.id).sort()).toEqual([f.viewer, f.projectAdmin, f.op].sort());
        expect(repeated.every((r) => r === p)).toBe(true);
        expect(spy).toHaveBeenCalledTimes(1);
      } finally {
        spy.mockRestore();
      }
      await pool.query("UPDATE iam.project SET provisioning=true WHERE id=$1", [f.p]);
      loader.role.clearAll();
      expect(await loader.role.load(key)).toBeNull();
      expect(await loader.rolesByDomain.load(key)).toEqual([]);
    });
  });

  return { statementSnapshot, changes };
}
