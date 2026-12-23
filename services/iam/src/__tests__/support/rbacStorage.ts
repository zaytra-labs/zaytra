import { seedOrganizationPolicy } from "./organizationPolicy.js";
import { initiate } from "../../repositories/organization/ownership.js";
import { iamGauges } from "../../gauges.js";
import { accountExecution, tenantExecution } from "./workflowExecution.js";
import { MembershipRepository } from "../../repositories/organization/MembershipRepository.js";
import { RoleRepository } from "../../repositories/organization/RoleRepository.js";
import { expect } from "@jest/globals";
export { contend } from "../../../../../scripts/testing/postgres.js";
import { assertJournal } from "../../../../../scripts/testing/postgres.js";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import type { Pool } from "pg";
import { v7 } from "uuid";
import { Cache, MemoryCacheStore, setCacheInstance } from "@zaytra/cache";
import { TransactionManager } from "@zaytra/service-runtime";
import { AuthorizationStateReader } from "../../repositories/authorization/AuthorizationStateReader.js";
import { runWithContext, type ServiceContext } from "../../context/index.js";
import type { IamKernelServices } from "../../kernel/types.js";
import type { Database } from "../../infrastructure/db/database.js";
import { OrganizationRepository } from "../../repositories/organization/OrganizationRepository.js";
import { OrganizationUpdateResultRepository } from "../../repositories/organization/OrganizationUpdateResultRepository.js";
import { ProjectRepository } from "../../repositories/project/ProjectRepository.js";
import { UserRepository } from "../../repositories/user/UserRepository.js";
import { AuthorizeScript } from "../../scripts/organization/AuthorizeScript.js";
import * as schema from "../../repositories/models/index.js";

export function storage(pool: Pool) {
  setCacheInstance(new Cache(new MemoryCacheStore(), { mode: "on" }));
  const db: Database = drizzle(pool, { schema });
  const tx = TransactionManager.forService("iam", db);
  const organization = new OrganizationRepository(db, tx);
  const membership = new MembershipRepository(db, tx);
  const role = new RoleRepository(db, tx, membership);
  const project = new ProjectRepository(db, tx);
  const user = new UserRepository(db, tx);
  const results = new OrganizationUpdateResultRepository(db, tx);
  const services = {
    repository: {
      organization,
      membership,
      role,
      project,
      user,
      txManager: tx,
      authorization: new AuthorizationStateReader(db, tx),
      organizationUpdateResult: results,
    },
    logger: { debug() {}, error() {} },
  } as unknown as IamKernelServices;
  function asActor<T>(
    userId: string,
    organizationId: string | null,
    work: () => Promise<T>,
    projectId?: string,
    sessionId?: string,
  ) {
    const execution =
      organizationId === null
        ? accountExecution(userId, v7())
        : tenantExecution(userId, organizationId, projectId);
    const authorization = {
      ...execution.authorization,
      sessionId: sessionId ?? execution.authorization.sessionId,
    };
    return runWithContext(
      {
        currentUser: { id: userId },
        workflowAuthorization: authorization,
        workflowExecution: { ...execution, authorization },
        kernel: {
          repository: services.repository,
          getServices: () => services,
          runScript: (
            script: typeof AuthorizeScript,
            input: Parameters<AuthorizeScript["run"]>[0],
          ) => new script(services).run(input),
        },
        loaders: {},
      } as unknown as ServiceContext,
      work,
    );
  }

  async function seedInstance() {
    const limits = Object.fromEntries(
      iamGauges.filter((g) => g.scope === "instance").map((g) => [g.key, g.default]),
    );
    await db.execute(
      sql`insert into iam.policy_snapshots values('instance','test',${JSON.stringify({ scope: "instance", target: "test", service: "iam", revision: 1, limits })}) on conflict do nothing`,
    );
  }
  async function propose(f: Fixture, recipient = f.second, actor = f.owner) {
    return tx.run(() =>
      initiate(tx.getConnection(), tenantExecution(actor, f.org).authorization, {
        kind: "propose",
        target: f.org,
        recipient,
      }),
    );
  }
  async function freshProposal(f: Fixture) {
    const proposalId = await propose(f);
    const sessionId = v7();
    await db.insert(schema.session).values({
      id: sessionId,
      realmId: schema.platformRealmId,
      userId: f.second,
      token: v7(),
      expiresAt: new Date(Date.now() + 3600000),
    });
    const asRecipient = <T>(work: () => Promise<T>) =>
      asActor(f.second, f.org, work, undefined, sessionId);
    return { proposalId, sessionId, asRecipient };
  }

  // Read committed data and the entire journal from outside the active transaction.
  async function snapshot() {
    return (
      await pool.query(`
      SELECT
        (SELECT jsonb_agg(t ORDER BY id) FROM iam.platform_identity t) AS users,
        (SELECT jsonb_agg(t ORDER BY id) FROM iam.organization t) AS organizations,
        (SELECT jsonb_agg(t ORDER BY id) FROM iam.project t) AS projects,
        (SELECT jsonb_agg(t ORDER BY id) FROM iam.organization_member t) AS members,
        (SELECT jsonb_agg(t ORDER BY id) FROM iam.user_role t) AS assignments,
        (SELECT jsonb_agg(t ORDER BY id) FROM iam.role t) AS roles,
        (SELECT jsonb_agg(t ORDER BY role_id,resource,action) FROM iam.role_permission t) AS permissions,
        (SELECT jsonb_agg(t ORDER BY tag) FROM cache.tag_versions t) AS versions,
        (SELECT jsonb_agg(t ORDER BY id) FROM cache.tag_changes t) AS journal
    `)
    ).rows[0];
  }

  async function observeChanges<T>(tags: string[], work: () => Promise<T>) {
    const before = await snapshot();
    const result = await work();
    const after = await snapshot();
    if (!tags.length) {
      expect(after).toEqual(before);
    } else {
      assertJournal(before, after, tags);
    }
    return result;
  }

  return {
    db,
    tx,
    organization,
    membership,
    role,
    project,
    user,
    results,
    services,
    asActor,
    seedInstance,
    propose,
    freshProposal,
    snapshot,
    observeChanges,
  };
}

export async function seedPlatformUsers(db: Database, ids: string[]) {
  const realmId = schema.platformRealmId;
  await db.insert(schema.authUser).values(
    ids.map((id) => ({
      id,
      realmId,
      email: id + "@example.test",
      emailVerified: true,
    })),
  );
  await db.insert(schema.platformUser).values(
    ids.map((id) => ({
      id,
      realmId,
      firstName: id,
    })),
  );
}

export async function seed(db: Database, ownerless = false) {
  const org = v7(),
    other = v7(),
    p = v7(),
    q = v7(),
    r = v7();
  const owner = v7(),
    second = v7(),
    target = v7(),
    actor = v7(),
    anotherActor = v7(),
    foreignOwner = v7();
  const projectP = `project:${p}` as const,
    projectQ = `project:${q}` as const,
    projectR = `project:${r}` as const;
  const scope = { kind: "project", organizationId: org, projectId: p } as const;
  await seedPlatformUsers(db, [owner, second, target, actor, anotherActor, foreignOwner]);
  await db
    .insert(schema.organization)
    .values([org, other].map((id) => ({ id, name: id, displayName: id })));
  for (const id of [org, other]) {
    await seedOrganizationPolicy(db, id);
  }
  await db.insert(schema.project).values(
    [p, q, r].map((id) => ({
      id,
      name: id,
      displayName: id,
      organizationId: id === r ? other : org,
    })),
  );
  const membership = v7();
  await db
    .insert(schema.organizationMember)
    .values([
      { id: v7(), organizationId: org, userId: owner, isOwner: !ownerless },
      { id: v7(), organizationId: org, userId: second },
      ...[actor, anotherActor].map((userId) => ({ id: v7(), organizationId: org, userId })),
      { id: membership, organizationId: org, userId: target },
      { id: v7(), organizationId: other, userId: target },
      { id: v7(), organizationId: other, userId: foreignOwner, isOwner: true },
    ]);
  const delegate = v7();
  const admin = v7(),
    member = v7(),
    op = v7(),
    opQ = v7(),
    opR = v7(),
    viewer = v7(),
    projectAdmin = v7();
  await db.insert(schema.role).values([
    { id: delegate, organizationId: org, domain: "org", name: "delegate" },
    { id: admin, organizationId: org, domain: "org", name: "admin", isSystem: true },
    { id: member, organizationId: org, domain: "org", name: "member", isSystem: true },
    { id: v7(), organizationId: other, domain: "org", name: "admin", isSystem: true },
    { id: projectAdmin, organizationId: org, domain: projectP, name: "admin", isSystem: true },
    { id: viewer, organizationId: org, domain: projectP, name: "viewer", isSystem: true },
    { id: op, organizationId: org, domain: projectP, name: "operator" },
    { id: opQ, organizationId: org, domain: projectQ, name: "operator" },
    { id: opR, organizationId: other, domain: projectR, name: "operator" },
  ]);
  await db.insert(schema.rolePermission).values([
    ...["org.members", "org.roles", "org.profile", "org.projects"].map((resource) => ({
      organizationId: org,
      roleId: delegate,
      resource,
      action: "admin" as const,
    })),
    { organizationId: org, roleId: op, resource: "project.data", action: "read" },
    { organizationId: org, roleId: opQ, resource: "project.data", action: "write" },
    { organizationId: other, roleId: opR, resource: "project.data", action: "admin" },
  ]);
  const assignmentId = v7(),
    qAssignment = v7(),
    rAssignment = v7();
  await db.insert(schema.userRole).values([
    ...[actor, anotherActor].flatMap((userId) => [
      { id: v7(), organizationId: org, domain: "org", roleId: delegate, userId },
      { id: v7(), organizationId: org, domain: projectP, roleId: projectAdmin, userId },
    ]),
    { id: v7(), organizationId: org, domain: "org", roleId: admin, userId: owner },
    { id: v7(), organizationId: org, domain: "org", roleId: admin, userId: second },
    {
      id: assignmentId,
      organizationId: org,
      domain: projectP,
      roleId: op,
      userId: target,
      grantedBy: owner,
    },
    { id: qAssignment, organizationId: org, domain: projectQ, roleId: opQ, userId: target },
    { id: rAssignment, organizationId: other, domain: projectR, roleId: opR, userId: target },
  ]);
  await db.execute(sql`INSERT INTO iam.user_role(id,organization_id,domain,role_id,user_id)
    SELECT uuidv7(), organization_id, domain, id, ${foreignOwner} FROM iam.role
    WHERE organization_id=${other} AND domain='org' AND name='admin'`);
  return {
    org,
    other,
    p,
    q,
    r,
    projectP,
    projectQ,
    projectR,
    owner,
    second,
    target,
    actor,
    anotherActor,
    foreignOwner,
    membership,
    scope,
    admin,
    member,
    op,
    opQ,
    opR,
    viewer,
    projectAdmin,
    assignmentId,
    qAssignment,
    rAssignment,
  };
}

export type Fixture = Awaited<ReturnType<typeof seed>>;
