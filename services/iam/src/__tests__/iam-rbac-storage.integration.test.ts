import { lifecycleCases } from "./support/lifecycleCases.js";
import { claimed } from "./support/deletion.js";
import { rosterPage } from "../repositories/organization/roster.js";
import { membershipRead } from "../services/membershipRead.js";
import { applyOrganizationCommand } from "../services/organizationCommand.js";
import { CommandResults } from "@zaytra/service-runtime";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { v7 } from "uuid";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { createResolverRegistry } from "@zaytra/graphql-resolver";
import { OrganizationMemberOperationAction } from "../api/graphql-admin/generated/types.js";
import type { ServiceContext } from "../context/types.js";
import { OrganizationResolver } from "../resolvers/admin/OrganizationResolver.js";
import { OrganizationMutationResolver } from "../resolvers/admin/OrganizationMutationResolver.js";
import { MemberResolver } from "../resolvers/admin/MemberResolver.js";
import { organizationUpdateOutcome } from "../authorization/organizationUpdateOutcome.js";
import { Pool } from "pg";
import { runner } from "node-pg-migrate";
import { getTableConfig } from "drizzle-orm/pg-core";
import { eq, sql } from "drizzle-orm";
import {
  CACHE_SCHEMA_SQL,
  CacheSession,
  defineCachedQuery,
  getCache,
  iamTags,
} from "@zaytra/cache";
import {
  organization,
  organizationMember,
  organizationUpdateResult,
  role,
  rolePermission,
  userRole,
} from "../repositories/models/index.js";
import {
  MemberRemoveScript,
  MemberAccessRemoveScript,
  MemberRoleChangeScript,
  MemberInviteScript,
  OwnershipTransferScript,
  MemberAccessGrantScript,
} from "../workflows/organization-update/scripts/index.js";
import { AuthorizeScript, BatchAuthorizeScript } from "../scripts/organization/index.js";
import { OrganizationCreateScript } from "../workflows/organization-create/scripts/OrganizationCreateScript.js";
import { contend, type Fixture, seed, seedPlatformUsers, storage } from "./support/rbacStorage.js";
import { authorizationCommandCases, runRolePosition } from "./support/authorizationCommands.js";
import { processReadCases } from "./support/processReads.js";
import { authorizationReadCases } from "./support/authorizationReads.js";
import { accessCases } from "./support/accessCases.js";

const url = process.env.IAM_RBAC_TEST_DATABASE_URL;
if (!url && process.env.IAM_RBAC_TEST_REQUIRED === "1") {
  throw new Error("IAM_RBAC_TEST_DATABASE_URL is required for the IAM storage job");
}
const integration = url ? describe : describe.skip;
const migrations = resolve("migrations/domains");
const migrate = () =>
  runner({
    databaseUrl: url!,
    dir: migrations + "/**/*.sql",
    useGlob: true,
    direction: "up",
    migrationsTable: "pgmigrations",
    migrationsSchema: "iam",
    createMigrationsSchema: true,
    singleTransaction: false,
    checkOrder: true,
    log: () => {},
  });

const actions = ["demote", "revoke", "remove"] as const;
type Action = (typeof actions)[number];

integration("IAM RBAC storage on PostgreSQL 18", () => {
  let pool: Pool;
  let store: ReturnType<typeof storage>;
  beforeAll(async () => {
    pool = new Pool({ connectionString: url, max: 6, connectionTimeoutMillis: 5000 });
    const { rows } = await pool.query(
      "SELECT current_database() AS name, current_setting('server_version_num')::int AS version",
    );
    expect(rows[0].name).toBe("zaytra_iam_rbac_test");
    expect(Math.floor(rows[0].version / 10000)).toBe(18);
    await pool.query(CACHE_SCHEMA_SQL);
    await migrate();
    await pool.query(
      "INSERT INTO iam.auth_realm(kind,enabled) VALUES('platform',true) ON CONFLICT DO NOTHING",
    );
    store = storage(pool);
    await store.seedInstance();
  }, 30000);
  afterAll(async () => {
    await pool?.end();
  });

  lifecycleCases(() => ({ pool, store }));
  const reads = authorizationReadCases(() => ({ pool, store }));
  const commands = authorizationCommandCases(() => ({ pool, store }));
  processReadCases(() => ({ pool, store }));

  it.each(
    reads.changes.flatMap((change) => [[change, "commit"] as const, [change, "rollback"] as const]),
  )(
    "SC-rb24 keeps one statement snapshot across %s and %s",
    (change, end) => reads.statementSnapshot(change, end === "rollback"),
    15000,
  );
  it("SC-ag11 rejects self-assignment before reading a target, including an identical grant", () =>
    commands.selfAssignment());
  it.each(["update", "delete"] as const)(
    "SC-rb31 reports roleId if the project disappears during role %s",
    (operation) => commands.closedRoleProject(operation),
    15000,
  );
  it(
    "SC-ou42 releases the first lock set and resolves an email reassigned during the wait",
    () => commands.reassignedInvitationEmail(),
    15000,
  );
  it.each([true, false])(
    "SC-gq36 serializes role deletion and new assignments (delete first = %s)",
    (deleteFirst) => commands.roleDeletionRace(deleteFirst),
    15000,
  );

  it("paginates only ready member organizations with filtered counts and scoped cursors", async () => {
    const userId = v7(),
      other = v7();
    await seedPlatformUsers(store.db, [userId, other]);
    const prefix = v7();
    const rows = ["a", "c", "b", "pending", "deleted", "invisible"].map((suffix, index) => ({
      id: v7(),
      name: prefix + suffix,
      displayName: index === 1 ? "B" : "A",
      createdAt: new Date(Date.UTC(2026, 0, index + 1)),
      updatedAt: new Date(Date.UTC(2026, 1, index + 1)),
      provisioning: suffix === "pending",
      lifecycleState: suffix === "pending" ? "PROVISIONING" : "ACTIVE",
      deletedAt: suffix === "deleted" ? new Date() : null,
    }));
    await store.db.insert(organization).values(rows);
    await store.db.insert(organizationMember).values(
      rows.slice(0, -1).map((row) => ({
        id: v7(),
        organizationId: row.id,
        userId,
      })),
    );
    const input = {
      userId,
      where: { name: { _contains: prefix } },
      orderBy: [
        { field: "displayName", direction: "asc" },
        { field: "name", direction: "desc" },
      ],
    } as const;
    const read = store.organization.getConnection.bind(store.organization);
    const nonMemberPage = await read({ userId: other, where: input.where, first: 10, orderBy: [] });
    expect(nonMemberPage.totalCount).toBe(0);
    const memberPage = await read({ ...input, first: 10, orderBy: [...input.orderBy] });
    expect(memberPage.edges.map((edge) => edge.nodeId)).toEqual(
      [2, 0, 1].map((index) => rows[index]!.id),
    );
    const page = { ...input, orderBy: [...input.orderBy] };
    const first = await read({ ...page, first: 1 });
    expect(first.totalCount).toBe(3);
    expect(first.edges.map((e) => e.nodeId)).toEqual([rows[2]!.id]);
    const after = first.pageInfo.endCursor!;
    const next = await read({ ...page, first: 2, after });
    expect(next.edges.map((e) => e.nodeId)).toEqual([rows[0]!.id, rows[1]!.id]);
    expect(next.pageInfo).toMatchObject({ hasPreviousPage: true, hasNextPage: false });
    expect(next.totalCount).toBe(3);
    const back = await read({ ...page, last: 1, before: next.pageInfo.startCursor });
    expect(back.edges).toEqual(first.edges);
    const end = await read({ ...page, first: 1, after: next.pageInfo.endCursor });
    expect(end).toMatchObject({
      edges: [],
      totalCount: 3,
      pageInfo: { startCursor: null, endCursor: null },
    });
    expect(await read({ ...page, first: 10, where: { displayName: { _eq: "A" } } })).toMatchObject({
      totalCount: 2,
    });
    for (const field of ["createdAt", "updatedAt"] as const) {
      const page = await read({
        userId,
        first: 3,
        where: { [field]: { _gt: rows[0]![field] } },
        orderBy: [{ field, direction: "desc" }],
      });
      expect(page.totalCount).toBe(2);
      expect(page.edges.map((e) => e.nodeId)).toEqual([rows[2]!.id, rows[1]!.id]);
    }
    expect(await read({ userId, first: 1, where: { id: { _eq: rows[5]!.id } } })).toMatchObject({
      edges: [],
      totalCount: 0,
    });
    await expect(read({ ...page, first: 1, after, userId: other })).rejects.toThrow();
    await expect(
      read({ ...page, first: 1, after, where: { displayName: { _eq: "A" } } }),
    ).rejects.toThrow();
    await expect(read({ ...page, first: 1, after, orderBy: [] })).rejects.toThrow();
    await expect(read({ userId })).rejects.toThrow();
    await expect(read({ userId, first: 101 })).rejects.toThrow();
    await expect(read({ userId, first: 1, last: 1 })).rejects.toThrow();
    await expect(
      read({ ...page, first: 1, orderBy: [input.orderBy[0], input.orderBy[0]] }),
    ).rejects.toThrow();
  });

  it("SC-om13 keeps microsecond order and constant statement count for one and fifty memberships", async () => {
    const f = await seed(store.db);
    const ids = Array.from({ length: 46 }, () => v7()); // The seed adds five members.
    await seedPlatformUsers(store.db, ids);
    await store.db
      .insert(organizationMember)
      .values(ids.map((userId) => ({ id: v7(), organizationId: f.org, userId })));
    await pool.query(
      "UPDATE iam.organization_member SET created_at='2026-01-01 00:00:00.123456+00' WHERE organization_id=$1",
      [f.org],
    );
    const read = (first: number, after?: string) =>
      membershipRead(store.services.repository, f.org, f.owner, [], async (access) => {
        expect(access.canReadMembers).toBe(true);
        const input = rosterPage(f.org, { first, after });
        const conn = store.tx.getConnection();
        const select = jest.spyOn(conn, "select");
        try {
          const page = await store.membership.roster(input);
          expect(select).toHaveBeenCalledTimes(2);
          return page;
        } finally {
          select.mockRestore();
        }
      });
    const first = await read(1);
    const rest = await read(50, first!.pageInfo.endCursor!);
    expect(rest?.totalCount).toBe(51);
    expect(rest?.edges).toHaveLength(50);
    expect(new Set([...first!.edges, ...rest!.edges].map((e) => e.node.id)).size).toBe(51);
    expect(() => rosterPage(f.other, { first: 1, after: first!.pageInfo.endCursor })).toThrow();
  });
  it("SC-om14 denies roster reads before fetching a page or count", async () => {
    const f = await seed(store.db);
    const read = jest.spyOn(store.membership, "roster");
    try {
      const ctx = {
        kernel: { repository: store.services.repository },
        adminContext: { organizationId: f.org, user: { id: f.target } },
      } as unknown as ServiceContext;
      const registry = createResolverRegistry<ServiceContext>()({
        organization: OrganizationResolver,
      });
      const resolver = await registry(ctx).organization(f.org);
      await expect(resolver.members({ first: 1 })).rejects.toMatchObject({
        extensions: { code: "FORBIDDEN" },
      });
      expect(read).not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
    }
  });

  it("applies every migration once and matches the Drizzle keys and SQL snapshot", async () => {
    const files = readdirSync(migrations, { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".sql"))
      .map((name) => name.split("/").at(-1)!.slice(0, -4))
      .sort();
    const journal = () => pool.query("SELECT name FROM iam.pgmigrations ORDER BY id");
    expect((await journal()).rows.map((row) => row.name)).toEqual(files);
    expect(await migrate()).toEqual([]);
    expect((await journal()).rowCount).toBe(files.length);
    const snapshot = readFileSync(resolve("../../e2e/snapshots/database-business.sql"), "utf8");
    // Only the lifecycle SQL uses these columns. The model leaves them out, so ordinary reads of an
    // organization do not load the reasons of its holds.
    const lifecycleColumns = [
      "cutoff_at",
      "holds",
      "lifecycle_generation",
      "purge_deadline_at",
      "request_id",
      "resumed_at",
    ];
    for (const table of [
      organization,
      organizationMember,
      role,
      rolePermission,
      userRole,
      organizationUpdateResult,
    ]) {
      const model = getTableConfig(table);
      const columns = await pool.query(
        `
        SELECT attname AS name, format_type(atttypid, atttypmod) AS type, attnotnull AS required
        FROM pg_attribute WHERE attrelid=$1::regclass AND attnum > 0 AND NOT attisdropped ORDER BY attname
      `,
        ["iam." + model.name],
      );
      const mapped = new Set(model.columns.map((column) => column.name));
      expect(columns.rows.map((row) => row.name).filter((name) => !mapped.has(name))).toEqual(
        table === organization ? lifecycleColumns : [],
      );
      expect(columns.rows.filter((row) => mapped.has(row.name))).toEqual(
        model.columns
          .map((column) => ({
            name: column.name,
            type: column.getSQLType().replace("varchar", "character varying"),
            // PostgreSQL computes a generated column, so the table has no NOT NULL constraint for it.
            required: column.notNull && !column.generated,
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      );
      for (const index of model.indexes) {
        const { rows } = await pool.query("SELECT pg_get_indexdef($1::regclass) AS definition", [
          "iam." + index.config.name,
        ]);
        expect(snapshot).toContain(rows[0].definition + ";");
      }
    }
    const index = getTableConfig(organizationMember).indexes.find(
      (entry) => entry.config.name === "idx_org_member_one_owner",
    );
    expect(index?.config.unique).toBe(true);
    expect(index?.config.where).toBeDefined();
    const key = getTableConfig(organizationUpdateResult).primaryKeys[0]!;
    expect(key.columns.map((c) => c.name)).toEqual(["organization_id", "actor_id", "command_id"]);
    const { rows } = await pool.query(
      "SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname='organization_update_result_pkey'",
    );
    expect(rows).toEqual([{ definition: "PRIMARY KEY (organization_id, actor_id, command_id)" }]);
    expect(snapshot).toContain(
      "ADD CONSTRAINT organization_update_result_pkey " + rows[0].definition + ";",
    );
  });

  it("enforces each composite key and permission constraint at a separate savepoint", async () => {
    const f = await seed(store.db);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const fails = async (
        constraint: string,
        code: string,
        statement: string,
        values: string[],
      ) => {
        await client.query("SAVEPOINT invalid_write");
        await expect(client.query(statement, values)).rejects.toMatchObject({ constraint, code });
        await client.query("ROLLBACK TO invalid_write");
      };
      const member =
        "INSERT INTO iam.organization_member(id,organization_id,user_id,is_owner) VALUES(uuidv7(),$1,$2,$3)";
      const assignment =
        "INSERT INTO iam.user_role(id,organization_id,user_id,domain,role_id) VALUES(uuidv7(),$1,$2,$3,$4)";
      const permission =
        "INSERT INTO iam.role_permission(organization_id,role_id,resource,action) VALUES($1,$2,$3,$4)";
      await fails("idx_org_member_unique", "23505", member, [f.org, f.target, "false"]);
      await fails("idx_org_member_one_owner", "23505", member, [f.org, f.foreignOwner, "true"]);
      await fails(
        "idx_org_member_one_owner",
        "23505",
        "UPDATE iam.organization_member SET is_owner=true WHERE id=$1",
        [f.membership],
      );
      await fails(
        "idx_role_org_domain_name",
        "23505",
        "INSERT INTO iam.role(id,organization_id,domain,name) VALUES(uuidv7(),$1,$2,'operator')",
        [f.org, f.projectP],
      );
      await fails("idx_user_role_unique", "23505", assignment, [
        f.org,
        f.target,
        f.projectP,
        f.viewer,
      ]);
      await fails("user_role_organization_member_fk", "23503", assignment, [
        f.org,
        f.foreignOwner,
        "org",
        f.member,
      ]);
      await fails("user_role_organization_domain_role_fk", "23503", assignment, [
        f.org,
        f.owner,
        f.projectP,
        f.opQ,
      ]);
      await fails("user_role_organization_domain_role_fk", "23503", assignment, [
        f.org,
        f.owner,
        f.projectR,
        f.opR,
      ]);
      await fails("role_permission_organization_role_fk", "23503", permission, [
        f.org,
        f.opR,
        "project.data",
        "read",
      ]);
      await fails("role_permission_pkey", "23505", permission, [
        f.org,
        f.op,
        "project.data",
        "read",
      ]);
      await fails("role_permission_action_check", "23514", permission, [
        f.org,
        f.op,
        "project.data",
        "unknown",
      ]);
      await client.query("DELETE FROM iam.role WHERE id=$1", [f.op]);
      expect(
        (await client.query("SELECT * FROM iam.user_role WHERE role_id=$1", [f.op])).rows,
      ).toEqual([]);
      expect(
        (await client.query("SELECT * FROM iam.role_permission WHERE role_id=$1", [f.op])).rows,
      ).toEqual([]);
      await client.query("DELETE FROM iam.organization_member WHERE id=$1", [f.membership]);
      expect(
        (await client.query("SELECT id FROM iam.user_role WHERE user_id=$1", [f.target])).rows,
      ).toEqual([{ id: f.rAssignment }]);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
    expect(await store.role.findUserRole(f.org, f.target, f.projectP)).toMatchObject({
      id: f.assignmentId,
    });
    expect(await store.role.findUserRole(f.org, f.target, f.projectQ)).toMatchObject({
      id: f.qAssignment,
    });
  });

  it.each([false, true])(
    "waits on the unique owner index (rollback=%s)",
    async (rollback) => {
      const f = await seed(store.db, true);
      const promote = (id: string) =>
        store.tx.getConnection().execute(sql`
      UPDATE iam.organization_member SET is_owner=true WHERE organization_id=${f.org} AND user_id=${id}
    `);
      const race = contend(
        pool,
        store.tx,
        () => promote(f.owner),
        () => promote(f.second),
        rollback,
      );
      if (rollback) {
        await race;
      } else {
        await expect(race).rejects.toMatchObject({
          cause: { code: "23505", constraint: "idx_org_member_one_owner" },
        });
      }
      expect((await store.membership.findOwner(f.org))?.userId).toBe(rollback ? f.second : f.owner);
    },
    15000,
  );

  async function change(f: Fixture, action: Action, userId: string, actorId: string) {
    const common = { organizationId: f.org, userId, actorId, domain: "org" };
    switch (action) {
      case "demote":
        return new MemberRoleChangeScript(store.services).run({ ...common, role: "member" });
      case "revoke":
        return new MemberAccessRemoveScript(store.services).run(common);
      case "remove":
        return new MemberRemoveScript(store.services).run(common);
    }
  }

  const pairs = actions.flatMap((first) =>
    actions.flatMap((second) => [false, true].map((rollback) => ({ first, second, rollback }))),
  );
  it.each(pairs)(
    "SC-rb15 serializes $first then $second (rollback=$rollback)",
    async ({ first, second, rollback }) => {
      const f = await seed(store.db, true);
      await store.observeChanges([iamTags.org(f.org)], async () => {
        const result = await contend(
          pool,
          store.tx,
          async () => {
            const applied = await change(f, first, f.owner, f.actor);
            expect(applied.userErrors).toEqual([]);
          },
          () => change(f, second, f.second, f.anotherActor),
          rollback,
        );
        expect(result.userErrors.map((e) => e.code)).toEqual(
          rollback ? [] : ["CANNOT_CHANGE_LAST_ADMIN_ROLE"],
        );
      });
      const admins = (await store.role.getUserRolesByDomain(f.org, "org")).filter(
        (a) => a.roleId === f.admin,
      );
      expect(admins.map((a) => a.userId)).toEqual([rollback ? f.owner : f.second]);
      expect(await store.membership.findOwner(f.org)).toBeNull();
    },
    15000,
  );

  async function prepareTransfer(f: Fixture) {
    const { proposalId, asRecipient } = await store.freshProposal(f);
    return () =>
      asRecipient(() =>
        new OwnershipTransferScript(store.services).run({
          organizationId: f.org,
          actorId: f.second,
          newOwnerId: f.second,
          proposalId,
        }),
      );
  }

  it.each(
    actions.flatMap((action) => [false, true].map((transferFirst) => ({ action, transferFirst }))),
  )(
    "SC-ow13 SC-ow14 rechecks the recipient after waiting for $action (transferFirst=$transferFirst)",
    async ({ action, transferFirst }) => {
      const f = await seed(store.db);
      const move = await prepareTransfer(f);
      const modify = () => change(f, action, f.second, f.actor);
      const result = await store.observeChanges([iamTags.org(f.org)], () =>
        contend(
          pool,
          store.tx,
          async () => {
            expect((await (transferFirst ? move() : modify())).userErrors).toEqual([]);
          },
          async () => (transferFirst ? modify() : move()).then((r) => r.userErrors),
          false,
        ),
      );
      const protectedOwnerCode =
        action === "remove" ? "CANNOT_REMOVE_OWNER" : "CANNOT_CHANGE_OWNER_ROLE";
      expect(result[0]?.code).toBe(transferFirst ? protectedOwnerCode : "STALE_PROPOSAL");
      const owner = await store.membership.findOwner(f.org);
      expect(owner?.userId).toBe(transferFirst ? f.second : f.owner);
      expect(await store.role.findAssignedRole(f.org, owner!.userId, "org")).toMatchObject({
        name: "admin",
        isSystem: true,
      });
    },
    15000,
  );

  it.each(pairs)(
    "SC-rb15 applies the full group for $first vs $second (rollback=$rollback)",
    async ({ first, second, rollback }) => {
      const f = await seed(store.db, true);
      const changeGroup = (action: Action, userId: string, actorId: string) => {
        const command = { organizationId: f.org, userId, domain: "org", role: "member" };
        const type = (
          {
            demote: "memberRoleChange",
            revoke: "memberAccessRemove",
            remove: "memberRemove",
          } as const
        )[action];
        return applyOrganizationCommand(store.services.repository, {
          organizationId: f.org,
          actorId,
          exclusive: false,
          operations: [{ type, command }],
        });
      };
      await store.observeChanges([iamTags.org(f.org)], async () => {
        const result = await contend(
          pool,
          store.tx,
          async () => {
            expect((await changeGroup(first, f.owner, f.actor)).kind).toBe("applied");
          },
          () => changeGroup(second, f.second, f.anotherActor),
          rollback,
        );
        expect(result).toMatchObject(
          rollback
            ? { kind: "applied" }
            : { kind: "rejected", error: { code: "CANNOT_CHANGE_LAST_ADMIN_ROLE" } },
        );
      });
      const remaining = (await store.role.getUserRolesByDomain(f.org, "org")).filter(
        (a) => a.roleId === f.admin,
      );
      expect(remaining.map((a) => a.userId)).toEqual([rollback ? f.owner : f.second]);
    },
    15000,
  );

  it("uses the L0 last-admin examples and preserves data on refusal", async () => {
    const f = await seed(store.db, true);
    await change(f, "revoke", f.owner, f.actor);
    const cases = accessCases.filter((example) =>
      ["SC-mc14", "SC-d8lp", "SC-mr15"].includes(example.scenarioId),
    );
    expect(cases).toHaveLength(3);
    await store.observeChanges([], async () => {
      for (const { operation, expected } of cases) {
        let action: (typeof actions)[number] = "revoke";
        if (operation.kind === "memberRoleChange") {
          action = "demote";
        } else if (operation.kind === "memberRemove") {
          action = "remove";
        }
        const result = await change(f, action, f.second, f.actor);
        expect(
          result.userErrors[0]?.code === "CANNOT_CHANGE_LAST_ADMIN_ROLE"
            ? "conflict"
            : "unexpected",
        ).toBe(expected.outcome);
      }
      await expect(store.propose(f)).rejects.toThrow("INVALID_TRANSFER");
    });
  });

  it("SC-ow11, SC-ow12 and SC-mc13 protect org ownership without restricting project access", async () => {
    const f = await seed(store.db);
    const { tx, services, observeChanges } = store;
    await observeChanges([], async () => {
      for (const actor of [f.owner, f.second, f.actor]) {
        await expect(store.propose(f, f.owner, actor)).rejects.toThrow("INVALID_TRANSFER");
      }
      for (const action of actions) {
        expect((await change(f, action, f.owner, f.actor)).userErrors[0]?.code).toBe(
          action === "remove" ? "CANNOT_REMOVE_OWNER" : "CANNOT_CHANGE_OWNER_ROLE",
        );
        expect((await change(f, action, f.actor, f.actor)).userErrors[0]?.code).toBe("FORBIDDEN");
      }
      for (const id of [f.target, f.foreignOwner, f.actor, v7()]) {
        await expect(store.propose(f, id)).rejects.toThrow("INVALID_TRANSFER");
      }
    });
    const projectAssignment = await tx.run(() =>
      store.role.createUserRole({
        scope: f.scope,
        userId: f.owner,
        roleId: f.projectAdmin,
        grantedBy: f.second,
      }),
    );
    const command = {
      userId: f.owner,
      organizationId: f.org,
      actorId: f.actor,
      domain: f.projectP,
    };
    const replace = (roleName: string) =>
      new MemberRoleChangeScript(services).run({ ...command, role: roleName });
    await observeChanges([iamTags.org(f.org)], async () => {
      expect((await replace("viewer")).member?.id).toBe(projectAssignment.id);
    });
    await observeChanges([], async () => {
      expect((await replace("viewer")).member?.id).toBe(projectAssignment.id);
    });
    expect((await replace("admin")).userErrors).toEqual([]);
    const revoke = () => new MemberAccessRemoveScript(services).run(command);
    expect(await revoke()).toMatchObject({
      success: true,
      removedAssignmentId: projectAssignment.id,
    });
    await observeChanges([], async () => {
      expect((await revoke()).userErrors[0]?.code).toBe("NOT_FOUND");
    });
    expect((await store.membership.findOwner(f.org))?.userId).toBe(f.owner);
    const before = await store.role.getUserRolesByDomain(f.org, "org");
    const transfer = await prepareTransfer(f);
    await observeChanges([iamTags.org(f.org)], async () => {
      expect((await transfer()).success).toBe(true);
    });
    await observeChanges([], async () =>
      expect((await transfer()).userErrors).toMatchObject([
        { code: "STALE_PROPOSAL", field: ["proposalId"] },
      ]),
    );
    expect((await store.membership.findOwner(f.org))?.userId).toBe(f.second);
    expect(await store.role.getUserRolesByDomain(f.org, "org")).toEqual(
      expect.arrayContaining(before),
    );
  });

  it("rejects missing caller transactions and rolls back either zero-row ownership transition", async () => {
    const f = await seed(store.db);
    const { organization, tx, observeChanges } = store;
    const from = {
      organizationId: f.org,
      userId: f.owner,
      membershipId: (await store.membership.findOwner(f.org))!.id,
    };
    const to = {
      organizationId: f.org,
      userId: f.second,
      membershipId: (await store.membership.findMember(f.org, f.second))!.id,
    };
    await observeChanges([], async () => {
      const reader = store.services.repository.authorization;
      const state = await reader.readCurrent({
        tenant: { kind: "organizationId", organizationId: f.org },
        actorId: f.owner,
        pairs: [{ userId: f.target, domain: f.projectP }],
      });
      if (state.kind !== "ready") {
        throw new Error("Missing test organization");
      }
      for (const mode of ["share", "update"] as const) {
        expect(() => reader.lockDependencies(state.snapshot, mode)).toThrow("transaction");
      }
      expect(() => reader.withLockAttempt(async () => {})).toThrow("transaction");
      for (const lock of [
        () => organization.lockForAccessChange(f.org),
        () => store.role.findRoleByIdForUpdate({ scope: f.scope, roleId: f.op }),
        () => store.project.lockReadyProjects(f.org, [f.p]),
        () => store.project.lockOrganization(f.org),
        () => store.project.lockProject(f.org, f.p),
        () => store.project.lockDomain(f.org, f.projectP),
      ]) {
        await expect(lock()).rejects.toThrow("transaction");
      }
      await expect(store.membership.addOwner(from)).rejects.toThrow("transaction");
      await expect(
        store.membership.addMemberIfAbsent({ ...to, invitedBy: f.actor }),
      ).rejects.toThrow("transaction");
      await expect(store.membership.removeMember(to)).rejects.toThrow("transaction");
      await expect(store.membership.transferOwnership(from, to)).rejects.toThrow("transaction");
      for (const field of ["membershipId", "organizationId", "userId"]) {
        for (const first of [true, false]) {
          const invalid = { [field]: v7() };
          await expect(
            tx.run(() =>
              store.membership.transferOwnership(
                first ? { ...from, ...invalid } : from,
                first ? to : { ...to, ...invalid },
              ),
            ),
          ).rejects.toThrow();
        }
      }
      // A real failure between updates must not commit the first flag change.
      await expect(
        tx.run(async () => {
          await tx.getConnection().execute(
            sql.raw(`
          CREATE FUNCTION pg_temp.reject_promotion() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN RAISE EXCEPTION 'promotion failed'; END $$;
          CREATE TRIGGER reject_promotion BEFORE UPDATE ON iam.organization_member
          FOR EACH ROW WHEN (NEW.is_owner) EXECUTE FUNCTION pg_temp.reject_promotion();
        `),
          );
          await store.membership.transferOwnership(from, to);
        }),
      ).rejects.toMatchObject({ cause: { message: "promotion failed" } });
    });
  });

  it("SC-rb20 scopes every assignment write, including a replacement by a foreign role", async () => {
    const f = await seed(store.db);
    const { tx, observeChanges } = store;
    const ref = { scope: f.scope, userId: f.target, assignmentId: f.assignmentId };
    await observeChanges([], () =>
      tx.run(async () => {
        for (const mismatch of [
          { ...ref, scope: { ...f.scope, organizationId: f.other } },
          { ...ref, scope: { ...f.scope, projectId: f.q } },
          { ...ref, userId: f.owner },
          { ...ref, assignmentId: f.qAssignment },
        ]) {
          expect(await store.role.updateUserRole(mismatch, f.viewer)).toBeNull();
          expect(await store.role.deleteUserRole(mismatch)).toBe(false);
        }
        expect(await store.role.updateUserRole(ref, f.opQ)).toBeNull();
        expect(await store.role.updateUserRole(ref, f.opR)).toBeNull();
        expect(await store.role.updateUserRole(ref, f.op)).toMatchObject({
          id: f.assignmentId,
          grantedBy: f.owner,
        });
        expect(
          await store.membership.addMemberIfAbsent({
            organizationId: f.org,
            userId: f.target,
            invitedBy: f.actor,
          }),
        ).toBeNull();
      }),
    );
    const before = await store.role.findUserRole(f.org, f.target, f.projectP);
    const after = await observeChanges([iamTags.org(f.org)], () =>
      tx.run(() => store.role.updateUserRole(ref, f.viewer)),
    );
    expect(after).toEqual({ ...before, roleId: f.viewer });
    expect(
      await observeChanges([iamTags.org(f.org)], () =>
        tx.run(() => store.role.deleteUserRole(ref)),
      ),
    ).toBe(true);
    expect(await observeChanges([], () => tx.run(() => store.role.deleteUserRole(ref)))).toBe(
      false,
    );
    expect((await store.role.findUserRole(f.org, f.target, f.projectQ))?.id).toBe(f.qAssignment);
    expect((await store.role.findUserRole(f.other, f.target, f.projectR))?.id).toBe(f.rAssignment);
  });

  it("SC-mr18 isolates cascades and stale membership IDs after a new invitation", async () => {
    const f = await seed(store.db);
    const { tx, services, observeChanges } = store;
    const stale = { organizationId: f.org, userId: f.target, membershipId: f.membership };
    await observeChanges([], () =>
      tx.run(async () => {
        for (const field of ["membershipId", "organizationId", "userId"]) {
          expect(await store.membership.removeMember({ ...stale, [field]: v7() })).toBe(false);
        }
      }),
    );
    await observeChanges([], async () => {
      await expect(
        tx.run(async () => {
          expect(await store.membership.removeMember(stale)).toBe(true);
          throw new Error("cancel");
        }),
      ).rejects.toThrow("cancel");
    });
    const removed = await observeChanges([iamTags.org(f.org)], () =>
      new MemberRemoveScript(services).run({ ...stale, actorId: f.actor }),
    );
    expect(removed.removedMemberId).toBe(f.membership);
    expect(await store.role.findUserRole(f.org, f.target, f.projectQ)).toBeNull();
    expect((await store.role.findUserRole(f.other, f.target, f.projectR))?.id).toBe(f.rAssignment);
    const invite = () =>
      new MemberInviteScript(services).run({
        organizationId: f.org,
        email: f.target + "@example.test",
        invitedBy: f.actor,
        roles: [
          { domain: f.projectP, role: "operator" },
          { domain: "org", role: "member" },
        ],
      });
    const invited = await observeChanges([iamTags.org(f.org)], invite);
    expect(invited.userErrors).toEqual([]);
    expect(invited.membershipId).not.toBe(f.membership);
    expect(invited.member?.id).not.toBe(f.assignmentId);
    expect((await store.membership.findMember(f.org, f.target))?.isOwner).toBe(false);
    await observeChanges([], async () => {
      expect((await invite()).userErrors[0]?.code).toBe("USER_ALREADY_MEMBER");
      expect(await tx.run(() => store.membership.removeMember(stale))).toBe(false);
      const assign = (roleName: string) =>
        new MemberAccessGrantScript(services).run({
          actorId: f.actor,
          organizationId: f.org,
          domain: f.projectP,
          userId: f.target,
          role: roleName,
        });
      expect((await assign("operator")).userErrors).toEqual([]);
      expect((await assign("viewer")).userErrors[0]?.code).toBe("CONFLICT");
    });
  });

  it("SC-cr15 rolls back catalog creation on a conflicting second system role", async () => {
    const f = await seed(store.db);
    const scope = { kind: "project" as const, organizationId: f.org, projectId: f.q };
    const viewer = { name: "viewer", displayName: "Viewer" };
    await expect(
      store.tx.run(() => store.role.createRoles(scope, [viewer, viewer])),
    ).rejects.toThrow();
    expect(await store.role.findRole(f.org, f.projectQ, "viewer")).toBeNull();
  });

  it("protects system roles and rejects every mismatched custom role reference, including empty sets", async () => {
    const f = await seed(store.db);
    const { tx, observeChanges } = store;
    await observeChanges([], () =>
      tx.run(async () => {
        for (const ref of [
          { scope: f.scope, roleId: f.viewer },
          { scope: f.scope, roleId: f.opQ },
          { scope: { ...f.scope, organizationId: f.other }, roleId: f.op },
          { scope: f.scope, roleId: v7() },
        ]) {
          expect(await store.role.updateRole(ref, { displayName: "Changed" })).toBeNull();
          expect(await store.role.setRolePermissions(ref, [])).toBeNull();
          expect(
            await store.role.setRolePermissions(ref, [
              { resource: "project.data", action: "read" },
            ]),
          ).toBeNull();
          expect(await store.role.deleteRole(ref)).toBeNull();
        }
        expect(await store.role.createRoles(f.scope, [])).toEqual([]);
        expect(
          await store.role.createRoleIfAbsent({
            scope: f.scope,
            name: "operator",
            displayName: "Existing",
          }),
        ).toBeNull();
        await expect(
          store.role.createRoles(f.scope, [{ name: "unknown", displayName: "Unknown" }]),
        ).rejects.toThrow("Unknown system role");
        await expect(
          store.role.createRoleIfAbsent({
            scope: f.scope,
            name: "admin",
            displayName: "Invalid",
          }),
        ).rejects.toThrow("reserved");
      }),
    );
  });

  it("serializes reciprocal permission changes before locking the target role", async () => {
    const f = await seed(store.db);
    const organizationId = f.org;
    const users = [f.second, f.target] as const;
    const ids = [v7(), v7()] as const;
    await store.db.delete(userRole).where(eq(userRole.userId, f.second));
    for (const i of [0, 1] as const) {
      const roleId = ids[i];
      await store.db
        .insert(role)
        .values({ id: roleId, name: "role" + i, organizationId, domain: "org" });
      await store.db.insert(rolePermission).values([
        { roleId, organizationId, resource: "org.roles", action: "write" },
        { roleId, organizationId, resource: "org.profile", action: "read" },
      ]);
      await store.db
        .insert(userRole)
        .values({ id: v7(), organizationId, userId: users[i], domain: "org", roleId });
    }
    const update = (i: 0 | 1) =>
      runRolePosition(store, users[i], {
        type: "roleUpdate",
        command: {
          organizationId,
          roleId: ids[i === 0 ? 1 : 0],
          operations: { permissions: [{ resource: "org.roles", action: "write" }] },
        },
      });
    const second = await contend(
      pool,
      store.tx,
      async () => {
        expect((await update(0)).applied).toBe(true);
        await expect(
          pool.query("SELECT id FROM iam.organization WHERE id=$1 FOR SHARE NOWAIT", [
            organizationId,
          ]),
        ).rejects.toMatchObject({ code: "55P03" });
      },
      () => update(1),
      false,
    );
    expect(second.applied).toBe(true);
  }, 15000);

  it("locks only the affected project during a project role update", async () => {
    const f = await seed(store.db);
    await store.tx.run(async () => {
      const result = await runRolePosition(store, f.actor, {
        type: "roleUpdate",
        command: { organizationId: f.org, roleId: f.op, operations: { displayName: "Updated" } },
      });
      expect(result.applied).toBe(true);
      const readProject = (id: string) =>
        pool.query("SELECT id FROM iam.project WHERE id=$1 FOR SHARE NOWAIT", [id]);
      await expect(readProject(f.p)).rejects.toMatchObject({ code: "55P03" });
      expect((await readProject(f.q)).rowCount).toBe(1);
    });
  });

  it("SC-f6js keeps a same-role retry free of writes even without delegation rights", async () => {
    const f = await seed(store.db);
    const roleId = v7(),
      organizationId = f.org,
      userId = f.target;
    await store.db
      .insert(role)
      .values({ id: roleId, name: "editor", organizationId, domain: "org" });
    await store.db.insert(rolePermission).values(
      ["org.members", "org.projects"].map((resource) => ({
        roleId,
        organizationId,
        resource,
        action: "write" as const,
      })),
    );
    await store.db
      .insert(userRole)
      .values({ id: v7(), organizationId, userId, domain: "org", roleId });
    const params = { organizationId, userId: f.second, domain: "org" as const, actorId: f.target };
    await store.observeChanges([], async () => {
      const change = await new MemberRoleChangeScript(store.services).run({
        ...params,
        role: "admin",
      });
      const assign = await new MemberAccessGrantScript(store.services).run({
        ...params,
        role: "admin",
      });
      expect(change.userErrors).toEqual([]);
      expect(assign.userErrors).toEqual([]);
    });
  });

  it("SC-rb21 compares permission sets, whitelists metadata, and rolls back metadata on insertion failure", async () => {
    const f = await seed(store.db);
    const { tx, observeChanges } = store;
    const ref = { scope: f.scope, roleId: f.op };
    const permissions = [
      { resource: "project.data", action: "read" },
      { resource: "project.profile", action: "write" },
    ];
    await observeChanges([iamTags.org(f.org)], () =>
      tx.run(async () => {
        const fields = {
          displayName: "Operator",
          isSystem: true,
          name: "admin",
          domain: "org",
          updatedAt: new Date(0),
        };
        const updated = await store.role.updateRole(ref, fields);
        expect(updated).toMatchObject({
          id: f.op,
          name: "operator",
          domain: f.projectP,
          isSystem: false,
          displayName: "Operator",
        });
        expect(updated?.updatedAt).not.toEqual(fields.updatedAt);
        expect(await store.role.setRolePermissions(ref, permissions)).toEqual({ changed: true });
      }),
    );
    await observeChanges([], () =>
      tx.run(async () => {
        await store.role.updateRole(ref, { displayName: "Operator" });
        expect(await store.role.setRolePermissions(ref, [...permissions].reverse())).toEqual({
          changed: false,
        });
      }),
    );
    await observeChanges([], async () => {
      await expect(
        tx.run(async () => {
          await store.role.updateRole(ref, { description: "Not committed" });
          await store.role.setRolePermissions(ref, [
            { resource: "project.data", action: "invalid" },
          ]);
        }),
      ).rejects.toMatchObject({ cause: { code: "23514" } });
    });
    const clear = () => tx.run(() => store.role.setRolePermissions(ref, []));
    expect(await observeChanges([iamTags.org(f.org)], clear)).toEqual({ changed: true });
    expect(await observeChanges([], clear)).toEqual({ changed: false });
  });

  it("SC-rd15 SC-rd17 SC-rd21 return the affected users and isolate a recreated role", async () => {
    const f = await seed(store.db);
    const { tx, observeChanges } = store;
    const remove = () =>
      runRolePosition(store, f.actor, {
        type: "roleDelete",
        command: { organizationId: f.org, roleId: f.op },
      });
    await observeChanges([], async () => {
      await expect(
        tx.run(async () => {
          await tx.getConnection().execute(
            sql.raw(`
          CREATE FUNCTION pg_temp.skip_delete() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN RETURN NULL; END $$;
          CREATE TRIGGER skip_delete BEFORE DELETE ON iam.role FOR EACH ROW EXECUTE FUNCTION pg_temp.skip_delete();
        `),
          );
          await remove();
        }),
      ).rejects.toThrow("Expected exactly one");
    });
    expect(await observeChanges([iamTags.org(f.org)], remove)).toMatchObject({
      entityId: f.op,
      affectedUserIds: [f.target],
    });
    expect(await store.role.findUserRole(f.org, f.target, f.projectP)).toBeNull();
    expect((await store.role.findUserRole(f.org, f.target, f.projectQ))?.roleId).toBe(f.opQ);
    const create = () =>
      runRolePosition(store, f.actor, {
        type: "roleCreate",
        command: {
          organizationId: f.org,
          domain: f.projectP,
          name: "operator",
          displayName: "Operator",
          permissions: [{ resource: "project.data", action: "read" }],
        },
      });
    const replacement = await observeChanges([iamTags.org(f.org)], create);
    expect(replacement.entityId).toBeTruthy();
    expect(replacement.entityId).not.toBe(f.op);
    expect(await store.role.findUserRole(f.org, f.target, f.projectP)).toBeNull();
    await observeChanges([], async () => {
      expect((await create()).errors[0]?.code).toBe("DUPLICATE");
      expect((await remove()).errors[0]?.code).toBe("NOT_FOUND");
    });
    const updated = await observeChanges([iamTags.org(f.org)], () =>
      runRolePosition(store, f.actor, {
        type: "roleUpdate",
        command: {
          organizationId: f.org,
          roleId: replacement.entityId!,
          operations: { description: "New description", permissions: [] },
        },
      }),
    );
    expect(updated.applied).toBe(true);
    expect(await store.role.findRoleById(f.org, replacement.entityId!)).toMatchObject({
      displayName: "Operator",
      description: "New description",
    });
  });

  it("SC-oc16 creates the pending catalog, sole owner and matching admin atomically", async () => {
    const { organization, services, asActor, observeChanges, tx } = store;
    const f = await seed(store.db);
    const org = v7();
    const create = () =>
      asActor(f.target, null, () =>
        new OrganizationCreateScript({
          ...services,
          applicationTokenValidation: {
            verifyWorkflowGrant: async (grant) =>
              grant.kind === "account" && grant.subject === f.target,
          } as typeof services.applicationTokenValidation,
        }).run({
          organizationId: org,
          instanceId: "test",
          provisionId: org,
          name: org,
          displayName: "New organization",
        }),
      );
    await observeChanges([], async () => {
      await expect(
        tx.run(async () => {
          expect((await create()).organization?.id).toBe(org);
          throw new Error("cancel");
        }),
      ).rejects.toThrow("cancel");
    });
    expect((await observeChanges([iamTags.org(org)], create)).organization?.provisioning).toBe(
      true,
    );
    expect(await store.membership.findOwner(org)).toBeNull();
    await organization.finishProvisioning(org);
    expect((await store.membership.findOwner(org))?.userId).toBe(f.target);
    expect(await store.role.findAssignedRole(org, f.target, "org")).toMatchObject({
      name: "admin",
      isSystem: true,
    });
    await observeChanges([], async () => {
      await organization.cancelProvisioning(org);
      expect(await organization.delete(v7())).toBe(false);
    });
  });

  it.each([false, true])(
    "SC-rb22 isolates uncommitted grants from other authorization reads (warm=%s)",
    async (warm) => {
      const { db, tx, services, observeChanges } = store;
      const f = await seed(db);
      const check = () =>
        new BatchAuthorizeScript(services).run({
          organizationId: f.org,
          requests: [
            { userId: f.target, domain: "org", resource: "org.projects", action: "write" },
          ],
        });
      if (warm) {
        expect(await check()).toEqual({ results: [false] });
      }
      await observeChanges([], async () => {
        await expect(
          tx.run(async () => {
            await store.role.createUserRole({
              scope: { kind: "org", organizationId: f.org },
              userId: f.target,
              roleId: f.admin,
              grantedBy: f.owner,
            });
            expect(await check()).toEqual({ results: [true] });
            throw new Error("cancel grant");
          }),
        ).rejects.toThrow("cancel grant");
        expect(await check()).toEqual({ results: [false] });
      });
    },
  );

  it("SC-rb22 drops transactional authorization results from parent queries and the request cache", async () => {
    const f = await seed(store.db);
    const parent = defineCachedQuery({
      service: "iam",
      name: "test.parent",
      version: 1,
      scope: "global",
      vary: [],
      localOnly: true,
      tags: () => [iamTags.org(f.org)],
    });
    const check = async () =>
      (
        await new BatchAuthorizeScript(store.services).run({
          organizationId: f.org,
          requests: [
            { userId: f.target, domain: "org", resource: "org.projects", action: "write" },
          ],
        })
      ).results[0];
    const load = jest.fn(() => store.tx.run(check));
    const read = () => getCache().get(parent, f.org, load);
    expect(await check()).toBe(false);
    await CacheSession.run(async () => {
      await expect(
        store.tx.run(async () => {
          await store.role.createUserRole({
            scope: { kind: "org", organizationId: f.org },
            userId: f.target,
            roleId: f.admin,
            grantedBy: f.owner,
          });
          expect(await read()).toBe(true);
          throw new Error("cancel");
        }),
      ).rejects.toThrow("cancel");
      expect(await read()).toBe(false);
    });
    expect(await read()).toBe(false);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("SC-svb8 rolls back the transaction and tags if policy loading fails after a write", async () => {
    const { db, tx, user, services, observeChanges } = store;
    const f = await seed(db);
    const failure = new Error("Policy loading failed");
    const enforce = jest
      .spyOn(services.repository.authorization, "readCurrent")
      .mockRejectedValueOnce(failure);
    try {
      await observeChanges([], async () => {
        await expect(
          tx.run(async () => {
            await user.setStatus(f.actor, "blocked");
            return new AuthorizeScript(services).run({
              organizationId: f.org,
              subject: f.target,
              domain: "org",
              resource: "org.projects",
              action: "write",
            });
          }),
        ).rejects.toBe(failure);
      });
      expect(enforce).toHaveBeenCalledTimes(1);
    } finally {
      enforce.mockRestore();
    }
  });

  it("SC-j4n9 and SC-od21 restrict project cleanup to returned rows, including pending projects", async () => {
    const { db, project, organization, tx, observeChanges } = store;
    const f = await seed(db);
    const tags = (id: string) => [
      iamTags.org(f.org),
      iamTags.project(id),
      iamTags.projectName(id),
      iamTags.organizationProjects(f.org),
    ];
    const byId = (id: string) => db.select().from(role).where(eq(role.id, id));
    await observeChanges([], async () => {
      expect(await project.close(f.org, new Date(), f.r)).toEqual([]);
      await project.cancelProvisioning(f.org, f.p);
      expect(await project.close(f.org, new Date(), f.p)).toEqual([]);
    });
    await claimed(db, { organizationId: f.org, projectId: f.p });
    await observeChanges([], async () => {
      await expect(
        tx.run(async () => {
          expect(await project.close(f.org, new Date(), f.p)).toEqual([f.p]);
          throw new Error("cancel");
        }),
      ).rejects.toThrow("cancel");
    });
    expect(await observeChanges(tags(f.p), () => project.close(f.org, new Date(), f.p))).toEqual([
      f.p,
    ]);
    expect(await byId(f.op)).toEqual([]);
    expect(await byId(f.viewer)).toEqual([]);
    expect(await byId(f.opQ)).toHaveLength(1);
    expect(await byId(f.opR)).toHaveLength(1);
    await observeChanges([], () => project.close(f.org, new Date(), f.p));
    const pending = v7(),
      cancelled = v7();
    for (const id of [pending, cancelled]) {
      await tx.run(async () => {
        await project.create({
          id,
          organizationId: f.org,
          name: id,
          displayName: id,
          status: "active",
        });
        await store.role.createRoles({ ...f.scope, projectId: id }, [
          { name: "admin", displayName: "Admin" },
        ]);
      });
    }
    await observeChanges(tags(cancelled), () => project.cancelProvisioning(f.org, cancelled));
    expect(
      await db
        .select()
        .from(role)
        .where(eq(role.domain, "project:" + cancelled)),
    ).toHaveLength(0);
    await observeChanges([...new Set([...tags(pending), ...tags(f.q)])], () =>
      tx.run(async () => {
        const now = new Date();
        await claimed(tx.getConnection(), { organizationId: f.org });
        expect(await organization.delete(f.org, now)).toBe(true);
        expect(await project.closeForOrganization(f.org, now)).toEqual([pending, f.q].sort());
      }),
    );
    expect(
      await db
        .select()
        .from(role)
        .where(eq(role.domain, "project:" + pending)),
    ).toHaveLength(0);
    expect(await byId(f.opQ)).toHaveLength(0);
    expect(await byId(f.opR)).toHaveLength(1);
  });

  it("SC-ou40 resolves the current role on replay only while both assignment and read access exist", async () => {
    const f = await seed(store.db);
    const registry = createResolverRegistry<ServiceContext>()({
      organizationMutation: OrganizationMutationResolver,
      organization: OrganizationResolver,
      member: MemberResolver,
    });
    const recorded = {
      id: f.assignmentId,
      organizationId: f.org,
      userId: f.target,
      domain: f.projectP,
      role: "viewer",
    };
    const broker = {
      runWorkflow: async () => ({
        organization: { id: f.org },
        operationResults: [
          {
            type: "memberRoleChange",
            entityId: recorded.id,
            applied: true,
            member: recorded,
            errors: [],
          },
        ],
        userErrors: [],
      }),
    };
    const replay = async (actorId: string) => {
      const context = {
        adminContext: { user: { id: actorId }, organizationId: f.org },
        loaders: {
          organization: { clear: jest.fn() },
          member: { clearAll: jest.fn() },
          role: { clearAll: jest.fn() },
          rolesByDomain: { clearAll: jest.fn() },
        },
        requestTimestamp: 1,
        kernel: {
          repository: store.services.repository,
          runScript: (
            Script: typeof AuthorizeScript,
            input: Parameters<AuthorizeScript["run"]>[0],
          ) => new Script(store.services).run(input),
          getServices: () => ({ broker }),
        },
      } as unknown as ServiceContext;
      const resolver: OrganizationMutationResolver = await registry(context).organizationMutation(
        {},
      );
      const result = await resolver.organizationUpdate({
        organizationId: encodeGlobalIdByType(f.org, GlobalIdEntity.Organization),
        operations: {
          members: [
            {
              action: OrganizationMemberOperationAction.ChangeRole,
              changeRole: {
                userId: encodeGlobalIdByType(f.target, GlobalIdEntity.User),
                domain: f.projectP,
                role: recorded.role,
              },
            },
          ],
        },
      });
      expect(result.userErrors).toEqual([]);
      const operation = result.operationResults[0]!;
      expect(operation.entityId).toBe(encodeGlobalIdByType(f.assignmentId, GlobalIdEntity.Member));
      return operation.member;
    };
    const member = await replay(f.owner);
    expect(member?.role()).toBe("operator");
    expect(await member?.id()).toBe(encodeGlobalIdByType(f.assignmentId, GlobalIdEntity.Member));
    expect(await replay(f.target)).toBeNull();
    const removed = await new MemberAccessRemoveScript(store.services).run({
      organizationId: f.org,
      domain: f.projectP,
      userId: f.target,
      actorId: f.actor,
    });
    expect(removed.userErrors).toEqual([]);
    expect(await replay(f.owner)).toBeNull();
  });

  it("requires the first assignment ID for an applied invitation", () => {
    const invite = {
      type: "memberInvite",
      applied: true,
      entity: { type: "OrganizationMember", id: v7() },
      audit: {
        action: "CREATE",
        affectedUserIds: [v7()],
        changes: [{ path: "members", kind: "ADD" }],
      },
    };
    const outcome = { kind: "committed", eventId: v7() };
    expect(organizationUpdateOutcome.safeParse({ ...outcome, operations: [invite] }).success).toBe(
      false,
    );
    expect(
      organizationUpdateOutcome.safeParse({
        ...outcome,
        operations: [
          { ...invite, assignmentId: v7(), userId: invite.audit.affectedUserIds[0], domain: "org" },
        ],
      }).success,
    ).toBe(true);
  });

  it.each(
    [true, false].flatMap((rejectFirst) =>
      [true, false].map((rollback) => ({ rejectFirst, rollback })),
    ),
  )(
    "SC-ou35 serializes apply with reject (rejectFirst=$rejectFirst, rollback=$rollback)",
    async ({ rejectFirst, rollback }) => {
      const { db, tx, results } = store;
      const f = await seed(db);
      const key = { organizationId: f.org, actorId: f.actor, commandId: v7(), inputHash: "race" };
      const apply = () =>
        results.apply(key, async () => ({
          kind: "committed",
          operations: [{ type: "fields", applied: false }],
        }));
      const reject = () =>
        results.rejectInTransaction(key, {
          kind: "rejected",
          operations: [
            {
              type: "fields",
              applied: false,
              status: "rejected",
              errors: [{ code: "CONFLICT", message: "Conflict", field: ["name"] }],
            },
          ],
        });
      await store.observeChanges([], async () => {
        const result = await contend(
          pool,
          tx,
          rejectFirst ? reject : apply,
          rejectFirst ? apply : reject,
          rollback,
        );
        expect(result).toMatchObject({
          status: "pending",
          outcome: { kind: rejectFirst !== rollback ? "rejected" : "committed" },
        });
        expect(await results.find(key)).toEqual(result);
        expect(
          await tx.run(() =>
            results.apply({ ...key, inputHash: "wrong" }, async () => {
              throw new Error("Repeated write");
            }),
          ),
        ).toEqual({ status: "conflict" });
      });
    },
    15000,
  );

  it.each([false, true])(
    "SC-ag17 two fresh commands grant one assignment (rollback=$rollback)",
    async (rollback) => {
      const f = await seed(store.db);
      const grant = (actorId: string) =>
        applyOrganizationCommand(store.services.repository, {
          organizationId: f.org,
          actorId,
          exclusive: false,
          operations: [
            {
              type: "memberAccessGrant",
              command: { organizationId: f.org, userId: f.target, domain: "org", role: "member" },
            },
          ],
        });
      let firstId: string | undefined;
      await store.observeChanges([iamTags.org(f.org)], async () => {
        const winner = await contend(
          pool,
          store.tx,
          async () => {
            const first = await grant(f.actor);
            if (first.kind !== "applied") {
              throw new Error("Initial assignment rejected");
            }
            firstId = first.results[0]!.member!.id;
          },
          () => grant(f.anotherActor),
          rollback,
        );
        if (winner.kind !== "applied") {
          throw new Error("Concurrent grant rejected");
        }
        expect(winner.results[0]!.applied).toBe(rollback);
        const id = winner.results[0]!.member!.id;
        expect(id === firstId).toBe(!rollback);
        expect((await store.role.findUserRole(f.org, f.target, "org"))?.id).toBe(id);
      });
    },
    15000,
  );

  it.each([true, false])(
    "holds both independent project receipts before committing (P first=%s)",
    async (pFirst) => {
      const f = await seed(store.db);
      const { tx, results } = store;
      const run = (domain: string) =>
        results.apply(
          { organizationId: f.org, actorId: f.actor, commandId: v7(), inputHash: domain },
          async () => {
            const change = await applyOrganizationCommand(store.services.repository, {
              organizationId: f.org,
              actorId: f.actor,
              exclusive: false,
              operations: [
                {
                  type: "memberAccessRemove",
                  command: { organizationId: f.org, userId: f.target, domain },
                },
              ],
            });
            if (change.kind !== "applied" || !change.results[0]?.applied) {
              throw new Error("Project change rejected");
            }
            return {
              kind: "committed",
              eventId: v7(),
              operations: [
                {
                  type: "memberAccessRemove",
                  applied: true,
                  entity: { type: "Member", id: change.results[0].entityId! },
                  audit: {
                    action: "UNLINK",
                    affectedUserIds: [f.target],
                    changes: [{ path: "members.access", kind: "REMOVE" }],
                  },
                },
              ],
            };
          },
        );
      const first = pFirst ? f.projectP : f.projectQ,
        second = pFirst ? f.projectQ : f.projectP;
      // Hold A after inserting its result. B must finish apply before A is allowed to commit.
      let release!: () => void, ready!: () => void;
      const held = new Promise<void>((resolve) => {
        ready = resolve;
      });
      const unlocked = new Promise<void>((resolve) => {
        release = resolve;
      });
      const a = tx.run(async () => {
        await tx.getConnection().execute(sql`SET LOCAL lock_timeout='3s'`);
        await run(first);
        ready();
        await unlocked;
      });
      try {
        await Promise.race([held, a]);
        await tx.run(async () => {
          await tx.getConnection().execute(sql`SET LOCAL lock_timeout='3s'`);
          expect((await run(second)).status).toBe("pending");
          expect(
            (
              await pool.query(
                "SELECT count(*)::int AS n FROM iam.organization_update_result WHERE organization_id=$1",
                [f.org],
              )
            ).rows[0].n,
          ).toBe(0);
        });
      } finally {
        release();
        await a;
      }
      expect(
        (
          await pool.query(
            "SELECT count(*)::int AS n FROM iam.organization_update_result WHERE organization_id=$1",
            [f.org],
          )
        ).rows[0].n,
      ).toBe(2);
    },
    15000,
  );

  it("SC-ou32 waits for the write decision without cancelling a retryable preparation", async () => {
    const { results, tx, db } = store;
    const f = await seed(db);
    const key = {
      organizationId: f.org,
      actorId: "a".repeat(160),
      commandId: v7(),
      inputHash: "logo",
    };
    const file = v7(),
      attachment = v7();
    expect(await results.hasRecoveryEvidence(key)).toBe(false);
    await tx.run(() => results.reserveLogo(key, file, attachment, ["fields"]));
    expect(await results.hasRecoveryEvidence(key)).toBe(true);
    const mismatch = { ...key, inputHash: "wrong" };
    expect(await results.hasRecoveryEvidence(mismatch)).toBe(false);
    await expect(
      tx.run(() => results.reserveLogo(mismatch, file, attachment, ["fields"])),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(await tx.run(() => results.resolveAttempt(key))).toBeNull();
    expect(await tx.run(() => results.reserveLogo(key, file, attachment, ["fields"]))).toBeNull();
    const saved = await tx.run(() =>
      results.apply(key, async () => ({
        kind: "committed" as const,
        operations: [{ type: "fields" as const, applied: false as const }],
      })),
    );
    expect(await tx.run(() => results.resolveAttempt(key))).toEqual(saved);
    expect(await results.hasRecoveryEvidence({ ...key, inputHash: "wrong" })).toBe(false);
  });

  it("SC-od14 rejects malformed identifiers before accessing the broker", async () => {
    const registry = createResolverRegistry<ServiceContext>()({
      organizationMutation: OrganizationMutationResolver,
    });
    const resolver = await registry({} as ServiceContext).organizationMutation({});
    for (const organizationId of [
      "invalid",
      encodeGlobalIdByType("invalid", GlobalIdEntity.Organization),
      encodeGlobalIdByType(v7(), GlobalIdEntity.User),
    ]) {
      await expect(
        resolver.organizationDelete({ organizationId, handle: "test", commandKey: v7() }),
      ).resolves.toMatchObject({
        organizationId: null,
        userErrors: [{ code: "INVALID_ID", field: ["organizationId"] }],
      });
    }
  });

  it.each(["remove", "transfer", "grant", "catalog"] as const)(
    "SC-rb33 direct %s waits for closure and observes commit or rollback",
    async (operation) => {
      const { tx, db } = store;
      for (const rollback of [false, true]) {
        const f = await seed(db);
        const members = await store.membership.getMembers(f.org);
        const ref = (userId: string) => ({
          organizationId: f.org,
          userId,
          membershipId: members.find((m) => m.userId === userId)!.id,
        });
        const write = async () => {
          if (operation === "remove") {
            return store.membership.removeMember(ref(f.target));
          }
          if (operation === "transfer") {
            await store.membership.transferOwnership(ref(f.owner), ref(f.second));
          } else if (operation === "grant") {
            await store.role.createUserRole({
              scope: { kind: "org", organizationId: f.org },
              roleId: f.member,
              userId: f.target,
              grantedBy: f.owner,
            });
          } else {
            await store.role.createRoles({ ...f.scope, projectId: f.q }, [
              { name: "viewer", displayName: "Viewer" },
            ]);
          }
          return true;
        };
        const attempt = contend(
          pool,
          tx,
          () =>
            tx.getConnection().execute(sql`
          WITH instant AS (SELECT clock_timestamp() AS at)
          UPDATE iam.organization SET lifecycle_state='PENDING_DELETION',request_id=gen_random_uuid(),
            lifecycle_generation=1,cutoff_at=instant.at,purge_deadline_at=instant.at+interval '720 hours'
          FROM instant WHERE id=${f.org}`),
          write,
          rollback,
        );
        if (rollback || operation === "remove") {
          await expect(attempt).resolves.toBe(rollback);
        } else {
          await expect(attempt).rejects.toThrow("Organization is not ready");
        }
      }
    },
    15000,
  );

  it("SC-rb33 direct membership and role writers reject a closed parent", async () => {
    const { tx, db, observeChanges } = store;
    const f = await seed(db);
    await pool.query("UPDATE iam.organization SET deleted_at=now() WHERE id=$1", [f.org]);
    const ref = { scope: f.scope, roleId: f.op };
    await observeChanges([], () =>
      tx.run(async () => {
        expect(
          await store.membership.addMemberIfAbsent({
            organizationId: f.org,
            userId: f.actor,
            invitedBy: f.owner,
          }),
        ).toBeNull();
        const assignment = { scope: f.scope, userId: f.target, assignmentId: f.assignmentId };
        expect(await store.role.updateUserRole(assignment, f.viewer)).toBeNull();
        expect(await store.role.deleteUserRole(assignment)).toBe(false);
        expect(
          await store.role.createRoleIfAbsent({
            scope: f.scope,
            name: "late",
            displayName: "Late",
          }),
        ).toBeNull();
        expect(await store.role.updateRole(ref, { displayName: "late" })).toBeNull();
        expect(await store.role.setRolePermissions(ref, [])).toBeNull();
        expect(await store.role.deleteRole(ref)).toBeNull();
      }),
    );
  });

  it("SC-ou32 persists a cancellation before release and blocks stale writers", async () => {
    const { db, tx, results } = store;
    const f = await seed(db);
    const key = { organizationId: f.org, actorId: f.actor, commandId: v7(), inputHash: "logo" };
    const fileId = v7(),
      attachmentId = key.commandId + ":0:logo";
    await tx.run(() => results.reserveLogo(key, fileId, attachmentId, ["fields"]));
    await expect(tx.run(() => results.resolveOrCancel(key))).resolves.toMatchObject({
      release: { fileId, attachmentId },
    });
    const write = jest.fn(async () => ({
      kind: "committed" as const,
      operations: [{ type: "fields" as const, applied: false }],
    }));
    await expect(tx.run(() => results.apply(key, write))).rejects.toThrow("CANCELLED");
    expect(write).not.toHaveBeenCalled();
    await tx.run(() => results.markReleased(key, attachmentId));
    expect((await tx.run(() => results.resolveOrCancel(key))).release).toBeUndefined();
    const receipts = new CommandResults("iam", tx);
    const ctx = { commandId: v7(), requestHash: "dates" };
    const initial = { items: [{ createdAt: new Date(), label: "2020-01-01T00:00:00.000Z" }] };
    const run = () => tx.run(() => receipts.once(ctx, "dates", async () => initial));
    await run();
    expect(await run()).toStrictEqual(initial);
  });

  it("SC-ou24 SC-ag17 keeps typed results through revocation, membership removal and completion", async () => {
    const { db, tx, results, observeChanges } = store;
    const f = await seed(db);
    const key = {
      organizationId: f.org,
      actorId: f.actor,
      commandId: v7(),
      inputHash: "normalized-input",
    };
    const eventId = v7();
    const write = jest.fn(async () => {
      const assignment = await store.role.createUserRole({
        userId: f.target,
        scope: { kind: "org", organizationId: f.org },
        roleId: f.member,
        grantedBy: f.actor,
      });
      return {
        kind: "committed" as const,
        eventId,
        operations: [
          { type: "ownership" as const, applied: false },
          {
            type: "memberAccessGrant" as const,
            applied: true,
            entity: { type: "Member" as const, id: assignment.id },
            userId: f.target,
            domain: "org",
            audit: {
              action: "LINK" as const,
              affectedUserIds: [f.target],
              changes: [{ path: "members.access", kind: "ADD" as const }],
            },
          },
        ],
      };
    });
    const run = () => tx.run(() => results.apply(key, write));
    await observeChanges([], async () => {
      await expect(
        tx.run(async () => {
          await run();
          throw new Error("failed checkpoint");
        }),
      ).rejects.toThrow("failed checkpoint");
      expect(await results.find(key)).toBeNull();
    });
    write.mockClear();
    const stored = await observeChanges([iamTags.org(f.org)], run);
    expect(stored).toMatchObject({ status: "pending", outcome: { kind: "committed", eventId } });
    expect(await results.find(key)).toEqual(stored);
    expect(await results.find({ ...key, actorId: f.anotherActor })).toBeNull();
    expect(await results.find({ ...key, organizationId: f.other })).toBeNull();
    await observeChanges([], async () => {
      const conflict = { ...key, inputHash: "different" };
      expect(await tx.run(() => results.apply(conflict, write))).toEqual({ status: "conflict" });
      expect(await results.complete(conflict)).toEqual({ status: "conflict" });
      expect(await run()).toEqual(stored);
    });
    const original = await store.role.findUserRole(f.org, f.target, "org");
    expect(stored).toMatchObject({
      outcome: {
        operations: [{ applied: false }, { entity: { type: "Member", id: original!.id } }],
      },
    });
    await change(f, "revoke", f.target, f.actor);
    await change(f, "remove", f.target, f.actor);
    await observeChanges([], async () => {
      expect(await run()).toEqual(stored);
      expect(await results.complete(key)).toEqual(stored);
      await tx.run(() => results.acknowledge(key, "event", eventId));
      const completed = await results.complete(key);
      expect(completed).toEqual({ ...stored, eventAccepted: true, status: "completed" });
      expect(await run()).toEqual(completed);
      expect(write).toHaveBeenCalledTimes(1);
      expect(await store.role.findUserRole(f.org, f.target, "org")).toBeNull();
    });
    const [row] = await db
      .select()
      .from(organizationUpdateResult)
      .where(eq(organizationUpdateResult.commandId, key.commandId));
    await expect(db.insert(organizationUpdateResult).values(row)).rejects.toMatchObject({
      cause: { code: "23505", constraint: "organization_update_result_pkey" },
    });
  });

  it("rechecks the command under lock, persists no-ops, and separates actors and organizations", async () => {
    const { db, tx, results, observeChanges } = store;
    const f = await seed(db);
    const key = { organizationId: f.org, actorId: f.actor, commandId: v7(), inputHash: "same" };
    const outcome = {
      kind: "committed" as const,
      operations: [{ type: "fields" as const, applied: false }],
    };
    const write = jest.fn(async () => outcome);
    const run = () => results.apply(key, write);
    await observeChanges([], async () => {
      expect(await contend(pool, tx, run, run, false)).toEqual({ status: "pending", outcome });
      expect(await results.complete(key)).toEqual({ status: "completed", outcome });
      expect(await tx.run(run)).toEqual({ status: "completed", outcome });
      expect(write).toHaveBeenCalledTimes(1);
      for (const other of [
        { ...key, organizationId: f.other },
        { ...key, actorId: f.anotherActor },
      ]) {
        expect(await tx.run(() => results.apply(other, write))).toEqual({
          status: "pending",
          outcome,
        });
      }
      expect(write).toHaveBeenCalledTimes(3);
      await expect(
        tx.run(() =>
          results.apply({ ...key, commandId: v7() }, async () => ({
            ...outcome,
            session: "excluded",
          })),
        ),
      ).rejects.toThrow();
    });
  }, 15000);

  it("SC-ou35 commits a confirmed rejection separately with compensation facts and no business journal", async () => {
    const { db, tx, results, organization, observeChanges } = store;
    const f = await seed(db);
    const key = { organizationId: f.org, actorId: f.actor, commandId: v7(), inputHash: "request" };
    const rejected = {
      kind: "rejected" as const,
      media: { kind: "releasePrepared" as const, fileId: v7(), attachmentId: v7(), effectId: v7() },
      operations: [
        {
          type: "fields" as const,
          applied: false as const,
          status: "rolledBack" as const,
          errors: [
            { code: "ROLLED_BACK", message: "Rolled back", field: ["operations", "fields"] },
          ],
        },
        {
          type: "memberRemove" as const,
          applied: false as const,
          status: "rejected" as const,
          errors: [
            {
              code: "CANNOT_REMOVE_OWNER",
              message: "Owner",
              field: ["operations", "members", "0", "remove", "userId"],
            },
          ],
        },
      ],
    };
    await observeChanges([], async () => {
      await expect(tx.run(() => results.reject(key, rejected))).rejects.toThrow("separate");
      await expect(
        tx.run(() =>
          results.apply(key, async () => {
            await organization.update(f.org, {
              logoId: rejected.media.fileId,
              logoAttachmentId: rejected.media.attachmentId,
            });
            throw new Error("rollback");
          }),
        ),
      ).rejects.toThrow("rollback");
      expect(await results.find(key)).toBeNull();
      expect(await results.reject(key, rejected)).toEqual({ status: "pending", outcome: rejected });
      expect(await results.reject({ ...key, inputHash: "different" }, rejected)).toEqual({
        status: "conflict",
      });
      expect((await results.complete(key))?.status).toBe("pending");
      await tx.run(() => results.acknowledge(key, "media", rejected.media.effectId));
      expect(await results.complete(key)).toEqual({
        mediaSettled: true,
        status: "completed",
        outcome: rejected,
      });
      expect(await results.reject(key, rejected)).toEqual({
        status: "completed",
        mediaSettled: true,
        outcome: rejected,
      });
    });
  });
});
