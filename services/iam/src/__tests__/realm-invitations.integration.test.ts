import { seedOrganizationPolicy } from "./support/organizationPolicy.js";
import { MembershipRepository } from "../repositories/organization/MembershipRepository.js";
import { RoleRepository } from "../repositories/organization/RoleRepository.js";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { bootstrapPlatform } from "../auth/platformBootstrap.js";
import { createDatabase, iamTransactions } from "../infrastructure/db/database.js";
import type { IamKernelServices } from "../kernel/types.js";
import { OrganizationRepository } from "../repositories/organization/OrganizationRepository.js";
import { ProjectRepository } from "../repositories/project/ProjectRepository.js";
import { UserRepository } from "../repositories/user/UserRepository.js";
import { AuthUserRepository } from "../repositories/user/AuthUserRepository.js";
import { MemberInviteScript } from "../workflows/organization-update/scripts/MemberInviteScript.js";
import { AuthorizationStateReader } from "../repositories/authorization/AuthorizationStateReader.js";
import { platformSettings, realmDatabase, type RealmDatabase } from "./support/realmDatabase.js";

const url = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
integration("Platform invitations", () => {
  let fixture: RealmDatabase;
  let organizationId: string;
  let script: MemberInviteScript;
  let users: UserRepository;
  let authorization: AuthorizationStateReader;
  let platform: AuthUserRepository;
  const invitedBy = "unverified-owner";
  const roles = [{ domain: "org", role: "reader" }];
  const invite = (email: string) => script.run({ organizationId, invitedBy, roles, email });

  beforeAll(async () => {
    fixture = await realmDatabase(url!);
    const db = createDatabase(fixture.pool);
    const txManager = iamTransactions(db);
    await bootstrapPlatform(db, platformSettings());
    users = new UserRepository(db, txManager);
    platform = new AuthUserRepository(db, { kind: "platform" });
    const organization = new OrganizationRepository(db, txManager);
    const membership = new MembershipRepository(db, txManager);
    const role = new RoleRepository(db, txManager, membership);
    const project = new ProjectRepository(db, txManager);
    authorization = new AuthorizationStateReader(db, txManager);
    script = new MemberInviteScript({
      repository: {
        organization,
        membership,
        role,
        user: users,
        project,
        txManager,
        authorization,
      },
      logger: { debug: () => {}, error: () => {} },
    } as unknown as IamKernelServices);
    await platform.create({ id: invitedBy, email: "owner@example.test" });
    organizationId = (
      await fixture.pool.query(
        "INSERT INTO iam.organization(name,display_name,provisioning,lifecycle_state) VALUES('invitation','Invitation',true,'PROVISIONING') RETURNING id",
      )
    ).rows[0].id;
    await txManager.run(() => membership.addOwner({ organizationId, userId: invitedBy }));
    await seedOrganizationPolicy(db, organizationId);
    await organization.finishProvisioning(organizationId);
    await fixture.pool.query(
      "INSERT INTO iam.role(organization_id,name,domain) VALUES($1,'reader','org')",
      [organizationId],
    );
  });
  afterAll(async () => {
    await fixture?.close();
  });

  const unavailable = {
    member: null,
    userErrors: [
      {
        code: "USER_NOT_FOUND",
        message: "Joining requires an active account with a verified email address",
        field: ["email"],
      },
    ],
  };
  async function assignments(id: string) {
    const { rows } = await fixture.pool.query(
      "SELECT (SELECT count(*)::int FROM iam.organization_member WHERE user_id=$1) AS members,(SELECT count(*)::int FROM iam.user_role WHERE user_id=$1) AS roles",
      [id],
    );
    return rows[0];
  }
  it("rejects unverified and missing users uniformly and grants one role to a verified platform member", async () => {
    const email = "invite@example.test";
    await platform.create({ id: "invite", email });
    expect(await invite(email)).toMatchObject(unavailable);
    expect(await invite("missing@example.test")).toMatchObject(unavailable);
    expect(await assignments("invite")).toEqual({ members: 0, roles: 0 });
    await fixture.pool.query("UPDATE iam.auth_user SET email_verified=true WHERE id='invite'");
    expect(await invite("Invite@Example.test")).toMatchObject({
      member: { userId: "invite", role: "reader" },
      userErrors: [],
    });
    expect(await assignments("invite")).toEqual({ members: 1, roles: 1 });
    expect(await users.setStatus("invite", "blocked")).toBe(true);
    expect(await users.setStatus("invite", "blocked")).toBe(false);
    expect(await assignments("invite")).toEqual({ members: 1, roles: 1 });
    expect(await invite(email)).toMatchObject(unavailable);
  });
  it.each([
    ["changed", "UPDATE iam.auth_user SET email='replacement@example.test' WHERE id=$1"],
    ["blocked", "UPDATE iam.auth_user SET status='blocked' WHERE id=$1"],
    ["unverified", "UPDATE iam.auth_user SET email_verified=false WHERE id=$1"],
  ])(
    "rechecks a %s recipient on a second connection before writing any assignments",
    async (id, change) => {
      const email = id + "@example.test";
      await platform.create({ id, email, emailVerified: true });
      const concurrent = await fixture.pool.connect();
      const original = authorization.lockDependencies.bind(authorization);
      const hook = jest.spyOn(authorization, "lockDependencies");
      try {
        await concurrent.query("BEGIN");
        await concurrent.query(change, [id]);
        hook.mockImplementationOnce(async (...args) => {
          const pending = original(...args);
          await concurrent.query("COMMIT");
          return pending;
        });
        expect(await invite(email)).toMatchObject(unavailable);
        expect(hook).toHaveBeenCalled();
        expect(await assignments(id)).toEqual({ members: 0, roles: 0 });
      } finally {
        hook.mockRestore();
        concurrent.release(true);
      }
    },
  );
  it("SC-i4ms SC-i4om serializes two invitations and counts a blocked member", async () => {
    const ids = ["seat-one", "seat-two"];
    for (const id of ids) {
      await platform.create({ id, email: id + "@example.test", emailVerified: true });
    }
    const [before] = (
      await fixture.pool.query(
        "select count(*)::int as n from iam.organization_member where organization_id=$1",
        [organizationId],
      )
    ).rows;
    await seedOrganizationPolicy(fixture.db, organizationId, { "iam.members": before.n + 1 });
    const decisions = await Promise.all(ids.map((id) => invite(id + "@example.test")));
    expect(decisions.filter((result) => result.member)).toHaveLength(1);
    expect(decisions.flatMap((result) => result.userErrors)).toMatchObject([
      { code: "LIMIT_EXCEEDED" },
    ]);
    const winner = decisions.findIndex((result) => result.member);
    expect(await assignments(ids[winner]!)).toEqual({ members: 1, roles: 1 });
    expect(await assignments(ids[1 - winner]!)).toEqual({ members: 0, roles: 0 });
    expect(await invite(ids[winner] + "@example.test")).toMatchObject({
      userErrors: [{ code: "USER_ALREADY_MEMBER" }],
    });
    expect(await users.setStatus(ids[winner]!, "blocked")).toBe(true);
    expect(await invite(ids[1 - winner] + "@example.test")).toMatchObject({
      member: null,
      userErrors: [{ code: "LIMIT_EXCEEDED" }],
    });
    expect(await assignments(ids[1 - winner]!)).toEqual({ members: 0, roles: 0 });
  });
});
