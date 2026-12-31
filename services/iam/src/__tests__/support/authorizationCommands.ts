import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { tenantExecution } from "./workflowExecution.js";
import { describe, expect, it, jest } from "@jest/globals";
import { sql } from "drizzle-orm";
import { v7 } from "uuid";
import { snapshotRbacCatalog } from "@zaytra/rbac";
import { AuthorizationPolicy } from "../../authorization/AuthorizationPolicy.js";
import type { OrganizationPosition } from "../../authorization/organizationTransitions.js";
import {
  applyOrganizationCommand,
  previewOrganizationCommand,
  type OrganizationCommand,
} from "../../services/organizationCommand.js";
import { commandAuthorization } from "../../services/commandAuthorization.js";
import { organizationGate } from "../../authorization/operationAccess.js";
import { projectCommand } from "../../workflows/mutationAuthorization.js";
import { authorize } from "../../services/authorize.js";
import { MemberAccessGrantScript } from "../../workflows/organization-update/scripts/MemberAccessGrantScript.js";
import { OrganizationUpdateScript } from "../../workflows/organization-update/scripts/OrganizationUpdateScript.js";
import { claimed } from "./deletion.js";
import { seedOrganizationPolicy } from "./organizationPolicy.js";
import { contend, seed, seedPlatformUsers, type Fixture } from "./rbacStorage.js";
import type { StorageSetup } from "./authorizationReads.js";

type Store = ReturnType<StorageSetup>["store"];
function actions(f: Fixture, store: Store) {
  const { org: organizationId } = f;
  const repo = store.services.repository;
  const command = (
    operations: readonly OrganizationPosition[],
    actorId = f.owner,
  ): OrganizationCommand => ({ organizationId, actorId, operations });
  const preview = (input: OrganizationCommand) => previewOrganizationCommand(repo, input);
  const apply = (input: OrganizationCommand) =>
    store.tx.run(() => applyOrganizationCommand(repo, input));
  const invite = (userId = f.foreignOwner): OrganizationPosition => ({
    type: "memberInvite",
    command: {
      organizationId,
      email: ` ${userId.toUpperCase()}@EXAMPLE.TEST `,
      roles: [{ domain: f.projectP, role: "operator" }],
    },
  });
  const grant = (
    userId = f.foreignOwner,
    domain: string = f.projectQ,
    role = "operator",
  ): OrganizationPosition => ({
    type: "memberAccessGrant",
    command: { organizationId, userId, domain, role },
  });
  const remove = (userId: string): OrganizationPosition => ({
    type: "memberRemove",
    command: { organizationId, userId },
  });
  const revoke = (userId: string, domain: string): OrganizationPosition => ({
    type: "memberAccessRemove",
    command: { organizationId, userId, domain },
  });
  const transfer = (proposalId: string): OrganizationPosition => ({
    type: "ownership",
    command: { organizationId, newOwnerId: f.second, proposalId },
  });
  return { repo, command, preview, apply, invite, grant, remove, revoke, transfer };
}

function updateRole(
  store: Store,
  f: Fixture,
  userId: string,
  style: "empty" | "metadata" | "write",
  roleId = f.op,
) {
  return runRolePosition(store, userId, {
    type: "roleUpdate",
    command: {
      organizationId: f.org,
      roleId,
      operations:
        style === "metadata"
          ? { description: "Updated" }
          : {
              permissions: style === "empty" ? [] : [{ resource: "project.data", action: "write" }],
            },
    },
  });
}

export async function runRolePosition(
  store: Store,
  actorId: string,
  operation: Extract<OrganizationPosition, { type: "roleCreate" | "roleUpdate" | "roleDelete" }>,
) {
  const { organizationId } = operation.command;
  const outcome = await store.tx.run(() =>
    applyOrganizationCommand(store.services.repository, {
      organizationId,
      actorId,
      operations: [operation],
    }),
  );
  if (outcome.kind === "rejected") {
    return { applied: false, entityId: undefined, affectedUserIds: [], errors: [outcome.error] };
  }
  return { ...outcome.results[0]!, errors: [] };
}

/** The suite registers the returned cases, so that their scenario IDs stand in its own titles. */
export function authorizationCommandCases(setup: StorageSetup) {
  async function selfAssignment() {
    const { store } = setup();
    const f = await seed(store.db);
    const reader = jest.spyOn(store.services.repository.authorization, "readInTransaction");
    try {
      await store.observeChanges("unchanged", async () => {
        for (const actorId of [f.owner, f.actor, f.second]) {
          for (const domain of ["org", f.projectP] as const) {
            const result = await store.asActor(actorId, f.org, () =>
              new MemberAccessGrantScript(store.services).run({
                organizationId: f.org,
                actorId,
                userId: actorId,
                domain,
                role: "admin",
              }),
            );
            expect(result.userErrors).toMatchObject([{ code: "FORBIDDEN", field: ["userId"] }]);
          }
        }
      });
      expect(reader).not.toHaveBeenCalled();
    } finally {
      reader.mockRestore();
    }
  }

  async function closedRoleProject(operation: "update" | "delete") {
    const { store, pool } = setup();
    const f = await seed(store.db);
    const attempt = async () => {
      const result =
        operation === "update"
          ? await updateRole(store, f, f.owner, "metadata")
          : await runRolePosition(store, f.owner, {
              type: "roleDelete",
              command: { organizationId: f.org, roleId: f.op },
            });
      return result.errors;
    };
    const errors = await contend(
      pool,
      store.tx,
      async () => {
        await claimed(store.tx.getConnection(), { organizationId: f.org, projectId: f.p });
        expect(await store.project.close(f.org, fromEpochMilliseconds(Date.now()), f.p)).toEqual([
          f.p,
        ]);
      },
      attempt,
      false,
    );
    expect(errors).toEqual([{ code: "NOT_FOUND", message: "Role not found", field: ["roleId"] }]);
    expect(await attempt()).toEqual(errors);
  }

  async function reassignedInvitationEmail() {
    const { pool, store } = setup();
    const f = await seed(store.db);
    const { command, apply, invite, repo } = actions(f, store);
    const nextOwner = v7();
    await seedPlatformUsers(store.db, [nextOwner]);
    const attempts = jest.spyOn(repo.authorization, "withLockAttempt");
    try {
      const input = command([invite()]);
      const result = await contend(
        pool,
        store.tx,
        async () => {
          const tx = store.tx.getConnection();
          await tx.execute(
            sql`UPDATE iam.auth_user SET email=${v7() + "@example.test"} WHERE id=${f.foreignOwner}`,
          );
          await tx.execute(
            sql`UPDATE iam.auth_user SET email=${f.foreignOwner + "@example.test"} WHERE id=${nextOwner}`,
          );
        },
        () => apply(input),
        false,
      );
      expect(attempts).toHaveBeenCalledTimes(2);
      expect(result).toMatchObject({
        kind: "applied",
        results: [{ member: { userId: nextOwner } }],
      });
      expect(await store.role.findUserRole(f.org, f.foreignOwner, f.projectP)).toBeNull();
    } finally {
      attempts.mockRestore();
    }
  }

  async function roleDeletionRace(deleteFirst: boolean) {
    const { store, pool } = setup();
    const f = await seed(store.db);
    const { command, apply, grant } = actions(f, store);
    const remove = () =>
      apply(command([{ type: "roleDelete", command: { organizationId: f.org, roleId: f.op } }]));
    const assign = () => apply(command([grant(f.second, f.projectP, "operator")]));
    const survivors = async () =>
      (
        await pool.query(
          `SELECT u.id, m.id AS member FROM iam.organization_member m
           LEFT JOIN iam.user_role u ON u.organization_id=m.organization_id
             AND u.user_id=m.user_id AND u.role_id<>$2
           WHERE m.organization_id=$1 ORDER BY m.id, u.id`,
          [f.org, f.op],
        )
      ).rows;
    const before = await survivors();
    const first = deleteFirst ? remove : assign;
    const second = deleteFirst ? assign : remove;
    const outcome = await contend(
      pool,
      store.tx,
      async () => {
        expect((await first()).kind).toBe("applied");
      },
      second,
      false,
    );
    expect(outcome.kind).toBe(deleteFirst ? "rejected" : "applied");
    expect(await store.role.findUserRole(f.org, f.second, f.projectP)).toBeNull();
    expect(await store.role.findUserRole(f.org, f.target, f.projectP)).toBeNull();
    expect(await store.role.findRoleById(f.org, f.op)).toBeNull();
    expect(await store.role.findRoleById(f.org, f.opQ)).toBeTruthy();
    expect(await survivors()).toEqual(before);
  }

  describe("L3 preview and locked transitions", () => {
    it("rejects a mixed batch at its final role and leaves the organization unchanged", async () => {
      const { store } = setup();
      const f = await seed(store.db);
      const { command, apply } = actions(f, store);
      await store.observeChanges("unchanged", async () => {
        const failed = await apply(
          command([
            { type: "fields", command: { organizationId: f.org, displayName: "Not committed" } },
            {
              type: "roleUpdate",
              command: {
                organizationId: f.org,
                roleId: f.op,
                operations: { displayName: "Updated" },
              },
            },
            { type: "roleDelete", command: { organizationId: f.org, roleId: v7() } },
          ]),
        );
        expect(failed).toMatchObject({
          kind: "rejected",
          position: 2,
          error: { code: "NOT_FOUND" },
        });
      });
    });

    it("SC-rb30 rejects noncanonical write keys before a database read or lock", async () => {
      const { store } = setup();
      const repo = store.services.repository;
      const org = v7(),
        actorId = v7();
      const upper = "ABCDEF01-1234-4789-ABCD-EF0123456789";
      const attempt = jest.spyOn(repo.authorization, "withLockAttempt");
      const current = jest.spyOn(repo.authorization, "readCurrent");
      try {
        const input = {
          organizationId: org,
          actorId,
          gates: [organizationGate(org, "org.roles", "write")],
        };
        const invalid = (field: string) => ({
          kind: "rejected",
          error: { code: "INVALID_INPUT", field: [field] },
        });
        expect(
          await commandAuthorization(repo, { ...input, organizationId: upper }, "preview"),
        ).toMatchObject(invalid("organizationId"));
        expect(
          await commandAuthorization(
            repo,
            {
              ...input,
              roles: [{ kind: "id", organizationId: org, roleId: upper }],
            },
            "role",
          ),
        ).toMatchObject(invalid("roleId"));
        expect(
          await commandAuthorization(
            repo,
            {
              ...input,
              roles: [
                {
                  kind: "name",
                  scope: { kind: "project", organizationId: org, projectId: upper },
                  name: "editor",
                },
              ],
            },
            "project",
          ),
        ).toMatchObject(invalid("projectId"));
        expect(
          await projectCommand(
            repo,
            {
              workflowAuthorization: tenantExecution(actorId, org, upper).authorization,
            },
            {
              userId: actorId,
              organizationId: org,
              projectId: upper,
              requestId: v7(),
              requestTimestamp: 1,
              locale: "en",
            },
            {
              subject: actorId,
              organizationId: org,
              domain: `project:${upper}`,
              resource: "project.profile",
              action: "write",
            },
            "projectUpdate",
          ),
        ).toMatchObject(invalid("projectId"));
        expect(attempt).not.toHaveBeenCalled();
        expect(current).not.toHaveBeenCalled();
      } finally {
        attempt.mockRestore();
        current.mockRestore();
      }
    });

    it("SC-ou43 checks the prepared logo against locked data before writing any profile field", async () => {
      const { pool, store } = setup();
      const f = await seed(store.db);
      const previous = v7(),
        winner = v7(),
        next = v7();
      await pool.query("UPDATE iam.organization SET logo_id=$1,logo_attachment_id=$1 WHERE id=$2", [
        previous,
        f.org,
      ]);
      const { preview, command } = actions(f, store);
      expect(
        await preview(
          command([{ type: "fields", command: { organizationId: f.org, logoId: next } }]),
        ),
      ).toMatchObject({ kind: "accepted", profile: { logoId: previous } });
      await pool.query("UPDATE iam.organization SET logo_id=$1,logo_attachment_id=$1 WHERE id=$2", [
        winner,
        f.org,
      ]);
      await store.observeChanges("unchanged", async () => {
        for (const logoId of [next, previous, null, winner]) {
          const result = await store.asActor(f.owner, f.org, () =>
            new OrganizationUpdateScript(store.services).run({
              organizationId: f.org,
              logoId,
              displayName: "Ignored",
              preparedLogo: { previous },
            }),
          );
          expect(result).toMatchObject({
            organization: null,
            userErrors: [{ code: "CONFLICT", field: ["logoId"] }],
          });
        }
      });
      const updated = await store.asActor(f.owner, f.org, () =>
        new OrganizationUpdateScript(store.services).run({
          organizationId: f.org,
          displayName: "Changed",
        }),
      );
      expect(updated.organization).toMatchObject({ logoId: winner, displayName: "Changed" });
    });

    it("SC-i4ms SC-i4mr rejects a grouped overflow before writes and reuses a removed seat", async () => {
      const { store } = setup();
      const f = await seed(store.db);
      const newcomer = v7();
      await seedPlatformUsers(store.db, [newcomer]);
      const { command, apply, invite, grant, remove } = actions(f, store);
      const count = async () =>
        (
          await store.db.execute<{ n: number }>(sql`select count(*)::int n
        from iam.organization_member where organization_id=${f.org}`)
        ).rows[0]!.n;
      const before = await count();
      await seedOrganizationPolicy(store.db, f.org, { "iam.members": before + 1 });
      await store.observeChanges("unchanged", async () => {
        expect(await apply(command([invite(), grant(), invite(newcomer)]))).toMatchObject({
          kind: "rejected",
          error: { code: "LIMIT_EXCEEDED" },
        });
      });
      expect(await count()).toBe(before);
      expect(await apply(command([invite()]))).toMatchObject({ kind: "applied" });
      expect(await apply(command([grant(), grant()]))).toMatchObject({
        kind: "applied",
        results: [{ applied: true }, { applied: false }],
      });
      expect(await count()).toBe(before + 1);
      expect(await apply(command([remove(f.foreignOwner), invite(newcomer)]))).toMatchObject({
        kind: "applied",
      });
      expect(await count()).toBe(before + 1);
      await seedOrganizationPolicy(store.db, f.org, { "iam.members": 0 });
      expect(await apply(command([remove(newcomer)]))).toMatchObject({ kind: "applied" });
      expect(await count()).toBe(before);
    });

    it("SC-ou41 binds an invitation to the account, grants Q, preserves retries and allocates new IDs after revocation", async () => {
      const { store } = setup();
      const f = await seed(store.db);
      const { command, preview, apply, invite, grant, revoke, remove } = actions(f, store);
      const input = command([
        invite(),
        grant(),
        grant(),
        revoke(f.foreignOwner, f.projectQ),
        grant(),
      ]);
      expect(await preview(input)).toMatchObject({ kind: "accepted" });
      expect(await store.role.findUserRole(f.org, f.foreignOwner, f.projectP)).toBeNull();
      const result = await apply(input);
      if (result.kind !== "applied") {
        throw new Error(result.error.message);
      }
      expect(result.results.map((r) => r.applied)).toEqual([true, true, false, true, true]);
      const [invited, q, same, removed, reissued] = result.results;
      expect(invited!.entityId).not.toBe(invited!.member!.id);
      expect(invited!.member).toMatchObject({ userId: f.foreignOwner, domain: f.projectP });
      expect(q!.member).toEqual(same!.member);
      expect(q!.entityId).toBe(removed!.entityId);
      expect(reissued!.entityId).not.toBe(removed!.entityId);
      expect(await store.role.findUserRole(f.org, f.foreignOwner, f.projectQ)).toMatchObject({
        id: reissued!.entityId,
        roleId: f.opQ,
        grantedBy: f.owner,
      });
      const replace = command([remove(f.foreignOwner), invite(), grant()]);
      const changed = await apply(replace);
      if (changed.kind !== "applied") {
        throw new Error(changed.error.message);
      }
      expect(changed.results[0]!.entityId).toBe(invited!.entityId);
      expect(changed.results[1]!.entityId).not.toBe(invited!.entityId);
      expect(changed.results[1]!.member!.id).not.toBe(invited!.member!.id);
      expect(changed.results[2]!.entityId).not.toBe(reissued!.entityId);
    });

    it("SC-ou31 cannot borrow ownership from a prior acceptance in the same group", async () => {
      const { store } = setup();
      const f = await seed(store.db);
      const { command, preview, apply, transfer, grant } = actions(f, store);
      const { proposalId, asRecipient } = await store.freshProposal(f);
      const input = command([transfer(proposalId), grant(f.owner, f.projectP)], f.second);
      const rejected = {
        kind: "rejected",
        position: 1,
        error: { code: "FORBIDDEN", field: ["role"] },
      };
      await store.observeChanges("unchanged", () =>
        asRecipient(async () => {
          expect(await preview(input)).toMatchObject(rejected);
          expect(await apply(input)).toMatchObject(rejected);
          expect(await apply(command([transfer(proposalId)], f.owner))).toMatchObject({
            kind: "rejected",
            error: { code: "FORBIDDEN" },
          });
          expect(await preview(command([transfer(proposalId)], f.second))).toMatchObject({
            kind: "accepted",
          });
        }),
      );
    });

    it("simulates both removals and ignores an orphan when protecting the last system administrator", async () => {
      const { pool, store } = setup();
      const f = await seed(store.db, true);
      const { command, preview, apply, remove, revoke } = actions(f, store);
      const input = command([remove(f.owner), revoke(f.second, "org")], f.actor);
      const rejected = {
        kind: "rejected",
        position: 1,
        error: { code: "CANNOT_CHANGE_LAST_ADMIN_ROLE" },
      };
      await store.observeChanges("unchanged", async () => {
        expect(await preview(input)).toMatchObject(rejected);
        expect(await apply(input)).toMatchObject(rejected);
      });
      await pool.query("UPDATE iam.auth_user SET status='blocked' WHERE id=$1", [f.second]);
      expect(await apply(command([remove(f.owner)], f.actor))).toMatchObject({
        ...rejected,
        position: 0,
      });
    });

    it("does not resolve recipients, addresses or roles before permission and self-target checks", async () => {
      const { store } = setup();
      const f = await seed(store.db);
      const { repo, command, preview, apply, invite, grant } = actions(f, store);
      const spy = jest.spyOn(repo.authorization, "readCurrent");
      try {
        expect(await preview(command([invite()], f.target))).toMatchObject({
          kind: "rejected",
          error: { code: "FORBIDDEN" },
        });
        expect(await apply(command([invite()], f.target))).toMatchObject({
          kind: "rejected",
          error: { code: "FORBIDDEN" },
        });
        expect(spy).toHaveBeenCalledTimes(2);
        for (const [request] of spy.mock.calls) {
          expect(request.invites).toBeUndefined();
          expect(request.roles).toBeUndefined();
          expect(request.pairs?.every((p) => p.userId === f.target)).toBe(true);
        }
        spy.mockClear();
        expect(await apply(command([grant(f.owner)]))).toMatchObject({
          kind: "rejected",
          error: { code: "FORBIDDEN" },
        });
        expect(spy).not.toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    });

    it("distinguishes GRANT_ACCESS, CHANGE_ROLE and a membership without assignments", async () => {
      const { store } = setup();
      const f = await seed(store.db);
      const { command, apply, invite, grant, revoke } = actions(f, store);
      expect(await apply(command([grant(f.target, f.projectP, "viewer")]))).toMatchObject({
        kind: "rejected",
        error: { code: "CONFLICT" },
      });
      const change: OrganizationPosition = {
        type: "memberRoleChange",
        command: {
          organizationId: f.org,
          userId: f.target,
          domain: f.projectP,
          role: "viewer",
        },
      };
      expect(await apply(command([change]))).toMatchObject({
        kind: "applied",
        results: [{ entityId: f.assignmentId, applied: true }],
      });
      expect(
        await apply(command([revoke(f.target, f.projectP), revoke(f.target, f.projectQ)])),
      ).toMatchObject({ kind: "applied" });
      expect(await apply(command([invite(f.target)]))).toMatchObject({
        kind: "rejected",
        error: { code: "USER_ALREADY_MEMBER" },
      });
      expect(await apply(command([change]))).toMatchObject({
        kind: "rejected",
        error: { code: "MEMBER_NOT_FOUND" },
      });
      expect(await apply(command([grant(f.target, f.projectP)]))).toMatchObject({
        kind: "applied",
      });
    });

    it("SC-n4ub refuses the whole invitation when the second role exceeds the initiator's authority", async () => {
      const { store } = setup();
      const f = await seed(store.db);
      const { command, preview, apply } = actions(f, store);
      const input = command(
        [
          {
            type: "memberInvite",
            command: {
              organizationId: f.org,
              email: f.foreignOwner + "@example.test",
              roles: [
                { domain: "org", role: "member" },
                { domain: f.projectP, role: "operator" },
              ],
            },
          },
        ],
        f.second,
      );
      await store.observeChanges("unchanged", async () => {
        const refusal = {
          kind: "rejected",
          error: { code: "FORBIDDEN", field: ["roles", "1", "role"] },
        };
        expect(await preview(input)).toMatchObject(refusal);
        expect(await apply(input)).toMatchObject(refusal);
      });
    });

    it("repeats the decision after preview and rolls back a write that diverges from RETURNING", async () => {
      const { pool, store } = setup();
      const f = await seed(store.db);
      const { command, preview, apply, grant } = actions(f, store);
      const input = command(
        [
          { type: "fields", command: { organizationId: f.org, displayName: "Changed" } },
          grant(f.second, f.projectP),
        ],
        f.actor,
      );
      expect(await preview(input)).toMatchObject({ kind: "accepted" });
      await pool.query("DELETE FROM iam.user_role WHERE domain='org' AND user_id=$1", [f.actor]);
      await store.observeChanges("unchanged", async () => {
        expect(await apply(input)).toMatchObject({
          kind: "rejected",
          error: { code: "FORBIDDEN" },
        });
        await expect(
          store.tx.run(async () => {
            await store.tx.getConnection()
              .execute(sql`CREATE FUNCTION pg_temp.substitute_grant() RETURNS trigger
            LANGUAGE plpgsql AS $$ BEGIN NEW.granted_by := NULL; RETURN NEW; END $$`);
            await store.tx.getConnection()
              .execute(sql`CREATE TRIGGER alter_test_grant BEFORE INSERT ON iam.user_role
            FOR EACH ROW EXECUTE FUNCTION pg_temp.substitute_grant()`);
            return apply({ ...input, actorId: f.owner });
          }),
        ).rejects.toThrow("diverged");
      });
    });

    it("SC-rb27 retains enabled grants, denies new incomplete assignments and allows metadata and explicit cleanup", async () => {
      const { pool, store } = setup();
      const f = await seed(store.db);
      const { repo, command, grant, apply } = actions(f, store);
      await pool.query(
        `INSERT INTO iam.role_permission(organization_id,role_id,resource,action)
        VALUES ($1,$2,'project.retired','admin')`,
        [f.org, f.op],
      );
      const pairs = [
        { userId: f.target, domain: f.projectP },
        { userId: f.target, domain: f.projectQ },
      ];
      const result = await repo.authorization.readCurrent({
        tenant: { kind: "organizationId", organizationId: f.org },
        pairs,
      });
      if (result.kind !== "ready") {
        throw new Error("Missing test organization");
      }
      expect(
        new AuthorizationPolicy(result.snapshot, snapshotRbacCatalog()).disabledGrantCount,
      ).toBe(1);
      expect(
        await authorize(repo.authorization, { organizationId: f.org }, [
          { ...pairs[0]!, resource: "project.retired", action: "read" },
          { ...pairs[0]!, resource: "project.data", action: "read" },
          { ...pairs[1]!, resource: "project.data", action: "write" },
          { userId: f.second, domain: f.projectP, resource: "project.profile", action: "write" },
        ]),
      ).toEqual([false, true, true, true]);
      expect(await apply(command([grant(f.second, f.projectP)]))).toMatchObject({
        kind: "rejected",
        error: { code: "INVALID_INPUT" },
      });
      expect((await updateRole(store, f, f.owner, "metadata")).applied).toBe(true);
      expect(
        (await pool.query("SELECT action FROM iam.role_permission WHERE role_id=$1", [f.op]))
          .rowCount,
      ).toBe(2);
      expect((await updateRole(store, f, f.owner, "empty")).applied).toBe(true);
      expect(
        (await pool.query("SELECT action FROM iam.role_permission WHERE role_id=$1", [f.op]))
          .rowCount,
      ).toBe(0);
    });

    it("resolves the target role by ID and cannot borrow project.data:write from Q to update P", async () => {
      const { pool, store } = setup();
      const f = await seed(store.db);
      await pool.query(
        `INSERT INTO iam.user_role(id,organization_id,user_id,domain,role_id)
        VALUES (uuidv7(), $1, $2, $3, $4)`,
        [f.org, f.second, f.projectQ, f.opQ],
      );
      expect(await updateRole(store, f, f.second, "write")).toMatchObject({
        applied: false,
        errors: [{ code: "FORBIDDEN", field: ["operations", "permissions", "0"] }],
      });
      expect((await updateRole(store, f, f.second, "write", f.opQ)).errors).toEqual([]);
      const spy = jest.spyOn(store.services.repository.authorization, "readCurrent");
      try {
        expect(await updateRole(store, f, f.owner, "metadata", "bad-id")).toMatchObject({
          applied: false,
          errors: [{ code: "INVALID_INPUT" }],
        });
        expect(spy).not.toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    });

    for (const style of ["empty", "metadata", "write"] as const) {
      it(`SC-rb26 rechecks the actor's current role before a ${style} change`, async () => {
        const { pool, store } = setup();
        const f = await seed(store.db);
        const result = await contend(
          pool,
          store.tx,
          () =>
            store.tx
              .getConnection()
              .execute(sql`DELETE FROM iam.user_role WHERE domain='org' AND user_id=${f.actor}`),
          () => updateRole(store, f, f.actor, style),
          false,
        );
        expect(result).toMatchObject({
          applied: false,
          errors: [{ code: "FORBIDDEN" }],
        });
        expect(await store.role.findRoleById(f.org, f.op)).toMatchObject({
          description: null,
        });
        expect(
          (await pool.query("SELECT action FROM iam.role_permission WHERE role_id=$1", [f.op]))
            .rows,
        ).toEqual([{ action: "read" }]);
      }, 15000);
    }

    for (const mutation of ["assignment", "permission"] as const) {
      for (const reverse of [false, true]) {
        it(`serializes ${mutation} revocation ${reverse ? "after" : "before"} assignment`, async () => {
          const { pool, store } = setup();
          const f = await seed(store.db);
          // The actor is entitled to assign a role, but only through this custom org permission.
          const editor = v7();
          await pool.query(
            "INSERT INTO iam.role(id,organization_id,domain,name) VALUES($1,$2,'org','editor')",
            [editor, f.org],
          );
          await pool.query(
            `INSERT INTO iam.role_permission(organization_id,role_id,resource,action)
            VALUES ($1,$2,'org.members','write')`,
            [f.org, editor],
          );
          await pool.query(
            "UPDATE iam.user_role SET role_id=$1 WHERE user_id=$2 AND domain='org'",
            [editor, f.second],
          );
          await pool.query("DELETE FROM iam.user_role WHERE id=$1", [f.assignmentId]);
          await pool.query("DELETE FROM iam.role_permission WHERE role_id=$1", [f.op]);
          const revoke = async () => {
            const conn = store.tx.getConnection();
            if (mutation === "permission") {
              await conn.execute(sql`DELETE FROM iam.role_permission WHERE role_id=${editor}`);
            } else {
              await conn.execute(
                sql`DELETE FROM iam.user_role WHERE role_id=${editor} AND user_id=${f.second}`,
              );
            }
          };
          const assign = () =>
            store.asActor(f.second, f.org, () =>
              new MemberAccessGrantScript(store.services).run({
                organizationId: f.org,
                domain: f.projectP,
                userId: f.target,
                actorId: f.second,
                role: "operator",
              }),
            );
          if (reverse) {
            await contend(
              pool,
              store.tx,
              async () => expect((await assign()).userErrors).toEqual([]),
              revoke,
              false,
            );
          } else {
            expect(await contend(pool, store.tx, revoke, assign, false)).toMatchObject({
              userErrors: [{ code: "FORBIDDEN" }],
            });
          }
          const result = await store.role.findUserRole(f.org, f.target, f.projectP);
          if (reverse) {
            expect(result).toMatchObject({ roleId: f.op, grantedBy: f.second });
          } else {
            expect(result).toBeNull();
          }
        }, 15000);
      }
    }

    it("holds the initiator's user row through the write and releases it on rollback", async () => {
      const { pool, store } = setup();
      const f = await seed(store.db);
      await contend(
        pool,
        store.tx,
        async () => expect((await updateRole(store, f, f.actor, "metadata")).applied).toBe(true),
        () =>
          store.tx
            .getConnection()
            .execute(sql`DELETE FROM iam.user_role WHERE domain='org' AND user_id=${f.actor}`),
        true,
      );
      expect(await store.role.findRoleById(f.org, f.op)).toMatchObject({
        description: null,
      });
    }, 15000);
  });

  return {
    selfAssignment,
    closedRoleProject,
    reassignedInvitationEmail,
    roleDeletionRace,
  };
}
