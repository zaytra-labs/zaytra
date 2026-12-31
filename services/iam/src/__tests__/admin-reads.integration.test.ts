import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { setServiceDeclarations } from "@zaytra/service-config";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { decode, encode } from "@zaytra/drizzle-query/cursor";
import { adminContextSubject } from "@zaytra/request-context";
import { graphql } from "graphql";
import { v7 } from "uuid";
import { AdminContextResolver } from "../api/http/admin-context/AdminContextResolver.js";
import { runWithContext, type ServiceContext } from "../context/index.js";
import type { Kernel } from "../kernel/Kernel.js";
import { AuthProvider } from "../kernel/Authorizable.js";
import { Loader } from "../loaders/Loader.js";
import * as models from "../repositories/models/index.js";
import { Repository } from "../repositories/Repository.js";
import { bootstrapOperator } from "../repositories/user/operatorAccess.js";
import { AuthorizeScript } from "../scripts/organization/AuthorizeScript.js";
import { ApplicationOAuthClientManagementService } from "../services/ApplicationOAuthClientManagementService.js";
import { previewOrganizationCommand } from "../services/organizationCommand.js";
import { adminSchema } from "./support/adminSchema.js";
import { claimed } from "./support/deletion.js";
import { seed, storage, type Fixture } from "./support/rbacStorage.js";
import { realmDatabase, type RealmDatabase } from "./support/realmDatabase.js";
import { statements as record, touched } from "./support/statements.js";

const url = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
jest.setTimeout(30000);

const schema = adminSchema();
const organizationId = (id: string) => encodeGlobalIdByType(id, GlobalIdEntity.Organization);
const projectId = (id: string) => encodeGlobalIdByType(id, GlobalIdEntity.Project);
const applicationId = (id: string) => encodeGlobalIdByType(id, GlobalIdEntity.Application);
const emptyPage = {
  edges: [],
  totalCount: 0,
  pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
};
const projectPage = `edges { cursor node { id name status } } totalCount
  pageInfo { hasNextPage hasPreviousPage startCursor endCursor }`;
const projectList = `query ($id: ID!, $first: Int, $after: String) {
  projects(organizationId: $id, first: $first, after: $after) { ${projectPage} }
}`;

type Grant = { resource: string; action: string };
type Page = {
  edges: { cursor: string; node: { id: string } | null }[];
  totalCount: number;
  pageInfo: { hasNextPage: boolean; endCursor: string };
};
const ids = (page: Page) => page.edges.map((edge) => edge.node!.id);

// The whole read path is real: the Admin Context resolver, the subgraph schema, the resolvers and
// PostgreSQL. Only the verification of an access token is replaced.
integration("Admin reads on PostgreSQL", () => {
  let db: RealmDatabase;
  let store: ReturnType<typeof storage>;
  let repository: Repository;
  let f: Fixture;

  beforeAll(async () => {
    setServiceDeclarations([]);
    db = await realmDatabase(url!);
    await db.pool.query("INSERT INTO iam.auth_realm(kind,enabled) VALUES('platform',true)");
    store = storage(db.pool);
    repository = await Repository.create({
      db: store.db,
      applicationAuthKeyring: { activeVersion: 1 },
    } as unknown as Parameters<typeof Repository.create>[0]);
    await store.seedInstance();
  });
  beforeEach(async () => {
    f = await seed(store.db);
  });
  afterAll(async () => {
    await db?.close();
  });

  async function signIn(userId: string) {
    const id = v7();
    await store.db.insert(models.session).values({
      id,
      realmId: models.platformRealmId,
      userId,
      token: v7(),
      expiresAt: fromEpochMilliseconds(Date.now() + 3_600_000),
    });
    return id;
  }

  /** The claims that the gateway would sign for this user, organization and project. */
  async function admit(userId: string, target: { org?: string; project?: string } = {}) {
    const sessionId = await signIn(userId);
    const resolved = await new AdminContextResolver({
      repository,
      applicationTokenValidation: {
        validateAdminAccessToken: async () => ({
          status: "active",
          realm: { id: models.platformRealmId },
          clientId: "zaytra-admin",
          tokenFamilyId: randomUUID(),
          scopes: ["openid"],
          userId,
          sessionId,
          expiresAt: fromEpochMilliseconds(Date.now() + 60_000),
          expirySource: "session",
        }),
      },
    } as unknown as Kernel).resolve({
      accessToken: "verified-by-fixture",
      organizationId: target.org && organizationId(target.org),
      projectName: target.project,
    });
    if (!resolved) {
      throw new Error("The fixture was not admitted");
    }
    return { ...resolved, sub: adminContextSubject(userId) };
  }

  type Claims = Awaited<ReturnType<typeof admit>>;
  type Execute = (
    source: string,
    variables?: Record<string, unknown>,
  ) => Promise<{ data: any; errors?: readonly any[] }>;

  /** Every call is a new request with the same claims, as during the life of an issued context. */
  function request(claims: Claims | null, overrides: Partial<ServiceContext> = {}): Execute {
    const oauthClients = new ApplicationOAuthClientManagementService(
      repository.applicationOAuthClient,
      repository.txManager,
      new AuthProvider(),
      { append: async () => {} } as never,
      {} as never,
    );
    const services = { repository, logger: { debug() {}, error() {}, info() {}, warn() {} } };
    return (source, variableValues) => {
      const context = {
        requestId: randomUUID(),
        currentUser: claims && { id: claims.user.id, sessionId: claims.sessionId, data: null },
        adminContext: claims ?? undefined,
        kernel: {
          repository,
          applicationOAuthClientManagement: oauthClients,
          getServices: () => services,
          runScript: (
            script: typeof AuthorizeScript,
            input: Parameters<AuthorizeScript["run"]>[0],
          ) => new script(services as never).run(input),
        },
        loaders: new Loader(repository, claims?.organizationId),
        ...overrides,
      } as unknown as ServiceContext;
      return runWithContext(context, async () => {
        const result = await graphql({ schema, contextValue: context, source, variableValues });
        return JSON.parse(JSON.stringify(result));
      });
    };
  }
  const as = async (userId: string, target?: { org?: string; project?: string }) =>
    request(await admit(userId, target));

  /** A GraphQL request reports a storage failure in its result and never rejects. */
  async function statements<T>(work: () => Promise<T>, failing?: RegExp) {
    const { result, error, texts } = await record(work, failing);
    if (error) {
      throw error;
    }
    return { result: result as T, texts };
  }

  async function assign(userId: string, org: string, domain: string, permissions: Grant[]) {
    const roleId = v7();
    await store.db
      .insert(models.role)
      .values({ id: roleId, organizationId: org, domain, name: "reader-" + roleId });
    await store.db
      .insert(models.rolePermission)
      .values(permissions.map((grant) => ({ organizationId: org, roleId, ...grant })) as never);
    await db.pool.query(
      "DELETE FROM iam.user_role WHERE organization_id=$1 AND domain=$2 AND user_id=$3",
      [org, domain, userId],
    );
    const id = v7();
    await store.db
      .insert(models.userRole)
      .values({ id, organizationId: org, domain, roleId, userId });
    return id;
  }
  const readable = (action = "read") => [{ resource: "project.profile", action }];
  const applicationReader = [{ resource: "org.applications", action: "read" }];

  async function createApplication(org: string, name: string, createdAt?: string) {
    const { application } = await repository.applicationAuthConfiguration.provisionApplication({
      organizationId: org,
      name,
      displayName: "Display " + name,
    });
    if (createdAt) {
      await db.pool.query("UPDATE iam.application SET created_at=$2 WHERE id=$1", [
        application.id,
        createdAt,
      ]);
    }
    return application.id;
  }
  /** The final local release of a claimed purge. */
  async function removeProject(id: string, org = f.org) {
    await claimed(store.db, { organizationId: org, projectId: id });
    expect(await store.project.close(org, fromEpochMilliseconds(Date.now()), id)).toEqual([id]);
  }
  async function createProject(org: string, createdAt: string, status = "active") {
    const id = v7();
    await db.pool.query(
      `INSERT INTO iam.project(id,organization_id,name,display_name,status,created_at)
       VALUES ($1,$2,$3,$3,$4,$5)`,
      [id, org, "p-" + id, status, createdAt],
    );
    return id;
  }

  describe("organization", () => {
    const byId =
      "query ($id: ID!) { selected: organization(by: { id: $id }) { id name displayName updatedAt } }";
    const byName =
      "query ($name: String!) { selected: organization(by: { name: $name }) { id name displayName updatedAt } }";

    it("SC-27iy SC-5h9p SC-gg5a a member reads the same live record by ID and by name in any context", async () => {
      await assign(f.target, f.org, "org", [{ resource: "org.members", action: "read" }]);
      for (const target of [{}, { org: f.org }, { org: f.other }]) {
        const execute = await as(f.target, target);
        for (const id of [f.org, f.other]) {
          const first = await execute(byId, { id: organizationId(id) });
          const second = await execute(byName, { name: id });
          expect(first.errors).toBeUndefined();
          expect(first.data.selected).toMatchObject({ id: organizationId(id), name: id });
          expect(second).toEqual(first);
        }
      }
    });

    it("SC-5h9p SC-6cdk reports a failed profile read at the alias without the previous value", async () => {
      const execute = await as(f.owner, { org: f.org });
      const read = () =>
        execute(
          `query ($id: ID!, $name: String!) {
            selected: organization(by: { id: $id }) { id name }
            named: organization(by: { name: $name }) { id name }
          }`,
          { id: organizationId(f.org), name: f.org },
        );
      const live = { id: organizationId(f.org), name: f.org };
      expect(await read()).toEqual({ data: { selected: live, named: live } });
      const { result, texts } = await statements(read, /"logo_id".* from "iam"\."organization"/);
      expect(touched(texts, "organization_member").length).toBeGreaterThan(0);
      expect(result.data).toEqual({ selected: null, named: null });
      expect(result.errors!.map((error) => error.path[0]).sort()).toEqual(["named", "selected"]);
      for (const error of result.errors!) {
        expect(error.message).toContain("Failed query");
      }
    });

    it("SC-9901 SC-u3vq resolves the renamed organization under an issued context", async () => {
      const execute = await as(f.owner, { org: f.org });
      const before = await execute(byId, { id: organizationId(f.org) });
      expect((await execute(byName, { name: f.org })).data).toEqual(before.data);
      const name = "renamed-" + f.org.slice(-12);
      await store.tx.run(() =>
        store.organization.update(f.org, { name, displayName: "Renamed", logoId: null } as never),
      );
      const after = await execute(byId, { id: organizationId(f.org) });
      expect(after.data.selected).toMatchObject({
        id: organizationId(f.org),
        name,
        displayName: "Renamed",
      });
      expect(after.data.selected.updatedAt).not.toBe(before.data.selected.updatedAt);
      expect(await execute(byName, { name: f.org })).toEqual({ data: { selected: null } });
      expect((await execute(byName, { name })).data).toEqual(after.data);
    });

    it("SC-hj37 does not look an organization up by its display name", async () => {
      const displayName = "display-" + f.org.slice(-12);
      await db.pool.query("UPDATE iam.organization SET display_name=$2 WHERE id=$1", [
        f.org,
        displayName,
      ]);
      const execute = await as(f.owner, { org: f.org });
      expect((await execute(byName, { name: f.org })).data.selected.displayName).toBe(displayName);
      expect(await execute(byName, { name: displayName })).toEqual({ data: { selected: null } });
    });

    it("SC-a7am SC-k09u does not distinguish a foreign, missing or deleted organization", async () => {
      const execute = await as(f.owner, { org: f.org });
      const hidden = { data: { selected: null } };
      expect(await execute(byId, { id: organizationId(f.other) })).toEqual(hidden);
      expect(await execute(byName, { name: f.other })).toEqual(hidden);
      expect(await execute(byId, { id: organizationId(randomUUID()) })).toEqual(hidden);
      expect((await execute(byId, { id: organizationId(f.org) })).data.selected).not.toBeNull();
      await db.pool.query(
        "UPDATE iam.organization SET deleted_at=now(), lifecycle_state='PURGED' WHERE id=$1",
        [f.org],
      );
      expect(await execute(byId, { id: organizationId(f.org) })).toEqual(hidden);
      expect(await execute(byName, { name: f.org })).toEqual(hidden);
    });

    it("SC-4qpn reads nothing for a skipped organization and keeps no context for the next request", async () => {
      const execute = await as(f.owner, { org: f.org });
      const source = `query ($id: ID!, $skip: Boolean!) {
        organization(by: { id: $id }) @skip(if: $skip) { id name }
      }`;
      const id = organizationId(f.org);
      const { result, texts } = await statements(() => execute(source, { id, skip: true }));
      expect(result).toEqual({ data: {} });
      expect(texts).toEqual([]);
      expect(await request(null)(source, { id, skip: false })).toEqual({
        data: { organization: null },
      });
    });

    it("SC-pm3n returns only visible organizations in one document in any order", async () => {
      const execute = await as(f.owner, { org: f.org });
      const own = "mine: organization(by: { id: $own }) { id }";
      const foreign = "theirs: organization(by: { id: $foreign }) { id }";
      const list = "all: organizations(first: 10) { edges { node { id } } totalCount }";
      for (const fields of [
        [own, foreign, list],
        [list, foreign, own],
      ]) {
        const result = await execute(`query ($own: ID!, $foreign: ID!) { ${fields.join(" ")} }`, {
          own: organizationId(f.org),
          foreign: organizationId(f.other),
        });
        expect(result.errors).toBeUndefined();
        expect(result.data).toEqual({
          mine: { id: organizationId(f.org) },
          theirs: null,
          all: { edges: [{ node: { id: organizationId(f.org) } }], totalCount: 1 },
        });
      }
    });
  });

  describe("organizations", () => {
    const list = `query ($first: Int, $after: String) {
      mine: organizations(first: $first, after: $after) { ${"edges { cursor node { id } } totalCount pageInfo { hasNextPage endCursor }"} }
    }`;

    it("SC-79ut an instance Owner sees only the organizations they belong to", async () => {
      expect(await bootstrapOperator(repository.txManager, f.target, "fixture")).toBeTruthy();
      await db.pool.query(
        "DELETE FROM iam.organization_member WHERE organization_id=$1 AND user_id=$2",
        [f.org, f.target],
      );
      const { data } = await (await as(f.target))(list, { first: 10 });
      expect(ids(data.mine)).toEqual([organizationId(f.other)]);
      expect(data.mine.totalCount).toBe(1);
    });

    it("SC-mxvn reports a failed page or count at the alias instead of an empty connection", async () => {
      const execute = await as(f.target);
      expect((await execute(list, { first: 10 })).data.mine.totalCount).toBe(2);
      for (const failing of [/count\(/i, /order by/i]) {
        const { result, texts } = await statements(() => execute(list, { first: 10 }), failing);
        expect(texts.some((text) => failing.test(text))).toBe(true);
        expect(result.data?.mine ?? null).toBeNull();
        expect(result.errors!.every((error) => error.path[0] === "mine")).toBe(true);
        expect(JSON.stringify(result)).not.toContain('totalCount":');
      }
    });

    it("SC-nhil refuses a foreign, unsupported or corrupted cursor", async () => {
      const execute = await as(f.target);
      const page = (await execute(list, { first: 1 })).data.mine as Page;
      expect(page.pageInfo.hasNextPage).toBe(true);
      const cursor = decode(page.pageInfo.endCursor);
      for (const after of [
        "not-a-cursor",
        encode({ ...cursor, type: "application" }),
        encode({ ...cursor, type: cursor.type + ".v0" }),
      ]) {
        const result = await execute(list, { first: 1, after });
        expect(result.data?.mine ?? null).toBeNull();
        expect(result.errors!.length).toBeGreaterThan(0);
        for (const error of result.errors!) {
          expect(error.path[0]).toBe("mine");
          expect(error.extensions.code).toBe("BAD_USER_INPUT");
        }
      }
      const next = (await execute(list, { first: 1, after: page.pageInfo.endCursor })).data.mine;
      expect([...ids(page), ...ids(next)].sort()).toEqual(
        [f.org, f.other].map(organizationId).sort(),
      );
    });
  });

  describe("applications", () => {
    const one = `query ($org: ID!, $app: ID!) {
      tenant: organization(by: { id: $org }) {
        realm: application(id: $app) {
          id organizationId name displayName description status revision archivedAt
        }
      }
    }`;
    const list = `query ($org: ID!, $first: Int, $last: Int, $after: String, $before: String, $where: ApplicationWhereInput) {
      tenant: organization(by: { id: $org }) {
        realms: applications(first: $first, last: $last, after: $after, before: $before, where: $where) {
          edges { cursor node { id name } } totalCount pageInfo { hasNextPage endCursor }
        }
      }
    }`;

    it("SC-61r2 SC-tse7 SC-z6ob returns the stored application to the owner and to a reader", async () => {
      const app = await createApplication(f.org, "store");
      const foreign = await createApplication(f.other, "store");
      await assign(f.target, f.org, "org", applicationReader);
      const variables = { org: organizationId(f.org), app: applicationId(app) };
      const outsider = await as(f.actor, { org: f.org });
      expect((await outsider(one, variables)).data).toEqual({ tenant: { realm: null } });
      const readers = [await as(f.owner, { org: f.org }), await as(f.target, { org: f.org })];
      const revision = async () =>
        (
          await db.pool.query(
            "SELECT revision FROM iam.application_policy WHERE application_id=$1",
            [app],
          )
        ).rows[0].revision;
      for (const execute of readers) {
        const { data, errors } = await execute(one, variables);
        expect(errors).toBeUndefined();
        expect(data.tenant.realm).toEqual({
          id: applicationId(app),
          organizationId: organizationId(f.org),
          name: "store",
          displayName: "Display store",
          description: null,
          status: "ACTIVE",
          revision: await revision(),
          archivedAt: null,
        });
        // The pair is the key: an application of another tenant is not found through this parent.
        expect(
          (await execute(one, { ...variables, app: applicationId(foreign) })).data.tenant,
        ).toEqual({ realm: null });
      }
      await db.pool.query("UPDATE iam.application SET deleted_at=now() WHERE id=$1", [app]);
      for (const execute of readers) {
        const { data } = await execute(one, variables);
        expect(data.tenant.realm).toMatchObject({
          id: applicationId(app),
          status: "ARCHIVED",
          revision: await revision(),
        });
        expect(Date.parse(data.tenant.realm.archivedAt)).not.toBeNaN();
      }
    });

    it("SC-a53t reports a storage failure of an authorized application read", async () => {
      const app = await createApplication(f.org, "store");
      const execute = await as(f.owner, { org: f.org });
      const read = (id: string) =>
        execute(one, { org: organizationId(f.org), app: applicationId(id) });
      expect(await read(randomUUID())).toEqual({ data: { tenant: { realm: null } } });
      const { result } = await statements(() => read(app), /"application"\."display_name"/);
      expect(result.data).toEqual({ tenant: { realm: null } });
      expect(result.errors!.length).toBeGreaterThan(0);
      for (const error of result.errors!) {
        expect(error.path.slice(0, 2)).toEqual(["tenant", "realm"]);
      }
    });

    it("SC-bs3v applies the policies of nested sensitive fields to an application reader", async () => {
      const app = await createApplication(f.org, "store");
      const variables = { org: organizationId(f.org), app: applicationId(app) };
      await assign(f.target, f.org, "org", applicationReader);
      const reader = await as(f.target, { org: f.org });
      expect((await reader(one, variables)).data.tenant.realm.id).toBe(applicationId(app));
      const nested = (field: string) => `query ($org: ID!, $app: ID!) {
        tenant: organization(by: { id: $org }) { realm: application(id: $app) { ${field} } }
      }`;
      const sensitive = {
        resource: "resource",
        auth: "auth { applicationId }",
        users: "users(first: 1) { totalCount }",
        oauthClients: "oauthClients(first: 1) { totalCount }",
        oauthClient: 'oauthClient(clientId: "unknown") { clientId }',
      };
      const owner = await as(f.owner, { org: f.org });
      for (const [field, selection] of Object.entries(sensitive)) {
        const denied = await reader(nested(selection), variables);
        // Only the selector of one client is nullable, so the application itself stays readable.
        const realm = field === "oauthClient" ? { oauthClient: null } : null;
        expect(denied.data).toEqual({ tenant: { realm } });
        expect(denied.errors).toHaveLength(1);
        expect(denied.errors![0].path.slice(0, 3)).toEqual(["tenant", "realm", field]);
        expect(denied.errors![0].extensions.code).toBe("FORBIDDEN");
        if (field !== "auth" && field !== "oauthClient") {
          const allowed = await owner(nested(selection), variables);
          expect(allowed.errors).toBeUndefined();
          expect(allowed.data.tenant.realm[field]).toBeTruthy();
        }
      }
    });

    it("SC-0dwa refuses an invalid page before the applications are read", async () => {
      await createApplication(f.org, "store");
      const execute = await as(f.owner, { org: f.org });
      const org = organizationId(f.org);
      const mine = await execute("{ organizations(first: 1) { pageInfo { endCursor } } }");
      const foreignCursor = mine.data.organizations.pageInfo.endCursor;
      const valid = (await execute(list, { org, first: 1 })).data.tenant.realms.pageInfo.endCursor;
      for (const page of [
        {},
        { first: 1, last: 1 },
        { first: 0 },
        { first: -1 },
        { last: 0 },
        { first: 101 },
        { last: 101 },
        { first: 1, before: valid },
        { last: 1, after: valid },
        { first: 1, after: "corrupted" },
        { first: 1, after: foreignCursor },
      ]) {
        const { result, texts } = await statements(() => execute(list, { org, ...page }));
        expect(result.data).toEqual({ tenant: null });
        expect(result.errors!.length).toBeGreaterThan(0);
        for (const error of result.errors!) {
          expect(error.path.slice(0, 2)).toEqual(["tenant", "realms"]);
          expect(error.extensions.code).toBe("BAD_USER_INPUT");
        }
        expect(touched(texts, "application")).toEqual([]);
      }
      for (const page of [{ first: 100 }, { last: 100 }]) {
        expect((await execute(list, { org, ...page })).data.tenant.realms.totalCount).toBe(1);
      }
    });

    it("SC-af34 continues from the key position when the set changes between pages", async () => {
      const at = (day: number) => `2026-01-0${day}T00:00:00.000Z`;
      const [oldest, archived, third, newest] = [
        await createApplication(f.org, "oldest", at(1)),
        await createApplication(f.org, "archived", at(3)),
        await createApplication(f.org, "third", at(4)),
        await createApplication(f.org, "newest", at(5)),
      ];
      const execute = await as(f.owner, { org: f.org });
      const read = async (after?: string) =>
        (
          await execute(list, {
            org: organizationId(f.org),
            first: 2,
            after,
            where: { status: ["ACTIVE"] },
          })
        ).data.tenant.realms as Page;
      const first = await read();
      expect(ids(first)).toEqual([newest, third].map(applicationId));
      await db.pool.query("UPDATE iam.application SET deleted_at=now() WHERE id=$1", [archived]);
      const inserted = await createApplication(f.org, "inserted", at(2));
      const early = await createApplication(f.org, "early", at(6));
      const second = await read(first.pageInfo.endCursor);
      expect(ids(second)).toEqual([inserted, oldest].map(applicationId));
      expect(second.pageInfo.hasNextPage).toBe(false);
      expect(ids(await read())).toEqual([early, newest].map(applicationId));
    });

    it("SC-lchm keeps a node load error at its alias and edge index", async () => {
      await createApplication(f.org, "store");
      await createApplication(f.org, "outlet");
      const execute = await as(f.owner, { org: f.org });
      const read = () => execute(list, { org: organizationId(f.org), first: 2 });
      expect((await read()).data.tenant.realms.edges).toHaveLength(2);
      const { result } = await statements(read, /"application"\."display_name"/);
      const paths = result.errors!.map((error) => error.path.slice(0, 5).join("."));
      expect(new Set(paths)).toEqual(new Set(["tenant.realms.edges.0.node"]));
      expect(result.data).toEqual({ tenant: null });
    });
  });

  describe("authorizationCheck", () => {
    const check = `query ($input: AuthorizeInput!) {
      can: authorizationCheck(input: $input) { allowed deniedReason }
    }`;
    const tuple = (org: string, resource = "org.profile", action = "read", domain = "org") => ({
      input: { organizationId: organizationId(org), domain, resource, action },
    });

    it("SC-0pqw SC-vab9 SC-5ugm evaluates the exact live permission in the exact organization", async () => {
      await assign(f.target, f.org, "org", [{ resource: "org.profile", action: "read" }]);
      for (const target of [{ org: f.org }, { org: f.other }]) {
        const execute = await as(f.target, target);
        expect((await execute(check, tuple(f.org))).data.can).toEqual({
          allowed: true,
          deniedReason: null,
        });
        expect((await execute(check, tuple(f.org, "org.profile", "write"))).data.can.allowed).toBe(
          false,
        );
        expect((await execute(check, tuple(f.org, "org.members"))).data.can.allowed).toBe(false);
        expect((await execute(check, tuple(f.other))).data.can.allowed).toBe(false);
        expect((await execute(check, tuple(f.org))).data.can.allowed).toBe(true);
      }
    });

    it("SC-23v0 evaluates a capability without a domain object behind it", async () => {
      const execute = await as(f.second, { org: f.org });
      const count = async () =>
        (
          await db.pool.query(
            "SELECT count(*)::int AS n FROM iam.application WHERE organization_id=$1",
            [f.org],
          )
        ).rows[0].n;
      expect(await count()).toBe(0);
      expect((await execute(check, tuple(f.org, "org.applications", "write"))).data).toEqual({
        can: { allowed: true, deniedReason: null },
      });
      expect(await count()).toBe(0);
    });

    it("SC-2d30 never computes a decision for a subject that the client names", async () => {
      const execute = await as(f.target, { org: f.org });
      expect((await (await as(f.owner))(check, tuple(f.org))).data.can.allowed).toBe(true);
      const { input } = tuple(f.org);
      const refused = await execute(check, { input: { ...input, subject: f.owner } });
      expect(refused.data).toBeUndefined();
      expect(refused.errors!.length).toBeGreaterThan(0);
      for (const change of [
        { domain: "user:" + f.owner },
        { domain: "project:" + f.owner },
        { resource: f.owner },
        { resource: "org.profile:" + f.owner },
      ]) {
        const result = await execute(check, { input: { ...input, ...change } });
        expect(result.data?.can?.allowed ?? false).toBe(false);
      }
    });

    it("SC-8704 denies incompatible tuples even to the owner", async () => {
      const execute = await as(f.owner, { org: f.org });
      for (const input of [
        tuple(f.org, "org.profile", "read", f.projectP),
        tuple(f.org, "org.unknown"),
        tuple(f.org, "*"),
        tuple(f.org, "org.profile", "publish"),
        tuple(f.org, "org.profile", "*"),
        tuple(f.org, "project.profile", "read", "project:broken"),
        tuple(f.org, "project.profile", "read", "project:*"),
        tuple(f.org, "project.profile", "read", "*"),
      ]) {
        const { data, errors } = await execute(check, input);
        expect(errors).toBeUndefined();
        expect(data.can.allowed).toBe(false);
        expect(data.can.deniedReason).toEqual(expect.any(String));
        expect(data.can.deniedReason).not.toContain(f.owner);
      }
    });

    it("SC-a4o1 decides for the user of the live session, including an opaque ID", async () => {
      const opaque = "OpaqueUser" + randomUUID().replaceAll("-", "").slice(0, 20);
      const realmId = models.platformRealmId;
      await store.db.insert(models.authUser).values({
        id: opaque,
        realmId,
        email: randomUUID() + "@example.test",
        emailVerified: true,
      });
      await store.db
        .insert(models.platformUser)
        .values({ id: opaque, realmId, firstName: "Opaque" });
      await store.db
        .insert(models.organizationMember)
        .values({ id: v7(), organizationId: f.org, userId: opaque });
      await assign(opaque, f.org, "org", [{ resource: "org.profile", action: "read" }]);
      const own = await as(opaque, { org: f.org });
      expect((await own(check, tuple(f.org))).data.can.allowed).toBe(true);
      expect((await own(check, tuple(f.org, "org.profile", "write"))).data.can.allowed).toBe(false);
      // The owner's claims and headers do not lend the owner's authority to another session.
      const mixed = request(await admit(f.target, { org: f.org }), {
        adminContext: (await admit(f.owner, { org: f.org })) as never,
        requestHeaders: { "x-user-id": f.owner } as never,
      });
      expect((await mixed(check, tuple(f.org))).data.can.allowed).toBe(false);
    });

    it("SC-jvqz denies an instance operator without a membership", async () => {
      await db.pool.query(
        `INSERT INTO iam.operator_assignment (user_id, role, assigned_by, purpose)
         VALUES ($1, 'Owner', 'fixture', 'Test operator')`,
        [f.foreignOwner],
      );
      const execute = await as(f.foreignOwner);
      expect((await execute(check, tuple(f.org))).data.can.allowed).toBe(false);
      expect((await execute(check, tuple(f.other))).data.can.allowed).toBe(true);
    });

    it("SC-t349 the owner bypass ends with the ownership", async () => {
      await db.pool.query("DELETE FROM iam.user_role WHERE organization_id=$1 AND user_id=$2", [
        f.org,
        f.owner,
      ]);
      const execute = await as(f.owner, { org: f.org });
      expect((await execute(check, tuple(f.org, "org.profile", "admin"))).data.can.allowed).toBe(
        true,
      );
      await store.db.transaction(async () => {
        await db.pool.query(
          `UPDATE iam.organization_member SET is_owner=false WHERE organization_id=$1 AND user_id=$2`,
          [f.org, f.owner],
        );
        await db.pool.query(
          `UPDATE iam.organization_member SET is_owner=true WHERE organization_id=$1 AND user_id=$2`,
          [f.org, f.second],
        );
      });
      for (const action of ["read", "admin"]) {
        expect((await execute(check, tuple(f.org, "org.profile", action))).data.can.allowed).toBe(
          false,
        );
      }
    });

    it("SC-1yvi performs no lookup for skipped platform fields", async () => {
      const execute = await as(f.owner, { org: f.org });
      const { result, texts } = await statements(() =>
        execute(
          `query ($input: AuthorizeInput!, $skip: Boolean!) {
            currentUser @skip(if: $skip) { id }
            authorizationCheck(input: $input) @skip(if: $skip) { allowed }
          }`,
          { ...tuple(f.org), skip: true },
        ),
      );
      expect(result).toEqual({ data: {} });
      expect(texts).toEqual([]);
    });

    it("SC-5rl0 one subject answers both aliases and the decision authorizes no later command", async () => {
      const assignment = await assign(f.target, f.org, "org", [
        { resource: "org.profile", action: "write" },
      ]);
      const execute = await as(f.target, { org: f.org });
      const { data, errors } = await execute(
        `query ($input: AuthorizeInput!) {
          can: authorizationCheck(input: $input) { allowed }
          me: currentUser { id }
        }`,
        tuple(f.org, "org.profile", "write"),
      );
      expect(errors).toBeUndefined();
      expect(data).toEqual({
        can: { allowed: true },
        me: { id: encodeGlobalIdByType(f.target, GlobalIdEntity.User) },
      });
      const preview = () =>
        previewOrganizationCommand(repository, {
          organizationId: f.org,
          actorId: f.target,
          operations: [
            { type: "fields", command: { organizationId: f.org, displayName: "Changed" } },
          ],
        });
      expect(await preview()).toMatchObject({ kind: "accepted" });
      await db.pool.query("DELETE FROM iam.user_role WHERE id=$1", [assignment]);
      expect(await preview()).toMatchObject({ kind: "rejected", error: { code: "FORBIDDEN" } });
    });
  });

  describe("projects", () => {
    const selected = `query { chosen: currentProject {
      id name displayName organization { id } membership { __typename }
    } }`;

    it("SC-e7m2 pages through active and inactive projects of the confirmed organization", async () => {
      await db.pool.query("UPDATE iam.project SET status='inactive' WHERE id=$1", [f.p]);
      const execute = await as(f.second, { org: f.org });
      const id = organizationId(f.org);
      const all = (await execute(projectList, { id, first: 10 })).data.projects;
      expect(all.totalCount).toBe(2);
      expect(
        all.edges.map(({ node }: { node: { id: string; status: string } }) => [
          node.id,
          node.status,
        ]),
      ).toEqual(
        expect.arrayContaining([
          [projectId(f.p), "INACTIVE"],
          [projectId(f.q), "ACTIVE"],
        ]),
      );
      const first = (await execute(projectList, { id, first: 1 })).data.projects as Page;
      expect(first).toMatchObject({ totalCount: 2, pageInfo: { hasNextPage: true } });
      const after = first.pageInfo.endCursor;
      const second = (await execute(projectList, { id, first: 1, after })).data.projects as Page;
      expect(second).toMatchObject({ totalCount: 2, pageInfo: { hasNextPage: false } });
      expect([...ids(first), ...ids(second)]).toEqual(ids(all));
    });

    it("SC-b8t5 SC-f2w6 lists only the selected project and does not count the hidden ones", async () => {
      await createProject(f.org, "2026-01-01T00:00:00Z");
      await assign(f.target, f.org, f.projectP, readable());
      const execute = await as(f.target, { org: f.org, project: f.p });
      const { data, errors } = await execute(projectList, { id: organizationId(f.org), first: 1 });
      expect(errors).toBeUndefined();
      expect(ids(data.projects)).toEqual([projectId(f.p)]);
      expect(data.projects.totalCount).toBe(1);
      expect(data.projects.pageInfo).toMatchObject({ hasNextPage: false, hasPreviousPage: false });
    });

    it("SC-c3u7 SC-j7a5 a context without an organization reads no project, even for an operator", async () => {
      await db.pool.query(
        `INSERT INTO iam.operator_assignment (user_id, role, assigned_by, purpose)
         VALUES ($1, 'Owner', 'fixture', 'Test operator')`,
        [f.anotherActor],
      );
      for (const userId of [f.owner, f.anotherActor]) {
        const execute = await as(userId);
        const { result, texts } = await statements(async () => [
          await execute(projectList, { id: organizationId(f.org), first: 10 }),
          await execute(selected),
        ]);
        expect(result).toEqual([{ data: { projects: emptyPage } }, { data: { chosen: null } }]);
        expect(touched(texts, "project")).toEqual([]);
      }
    });

    it("SC-l6d9 continues the project list from its key position when the set changes", async () => {
      const at = (day: number) => `2026-01-0${day}T00:00:00.000Z`;
      await removeProject(f.p);
      await removeProject(f.q);
      const [a, b, deleted, last] = [
        await createProject(f.org, at(1)),
        await createProject(f.org, at(2)),
        await createProject(f.org, at(3)),
        await createProject(f.org, at(5)),
      ];
      const execute = await as(f.second, { org: f.org });
      const read = async (after?: string) =>
        (await execute(projectList, { id: organizationId(f.org), first: 2, after })).data
          .projects as Page;
      const first = await read();
      expect(ids(first)).toEqual([a, b].map(projectId));
      await removeProject(deleted);
      const inserted = await createProject(f.org, at(4));
      const second = await read(first.pageInfo.endCursor);
      expect(ids(second)).toEqual([inserted, last].map(projectId));
      expect(second.pageInfo.hasNextPage).toBe(false);
    });

    it("SC-q6v4 refuses an invalid organization ID before any read", async () => {
      const execute = await as(f.second, { org: f.org });
      for (const id of [f.org, "corrupted", applicationId(f.org)]) {
        const { result, texts } = await statements(() => execute(projectList, { id, first: 1 }));
        expect(result.errors).toMatchObject([
          { path: ["projects"], extensions: { code: "INVALID_ID" } },
        ]);
        expect(texts).toEqual([]);
      }
    });

    it("SC-r3h7 returns the empty page without a permission and without projects", async () => {
      const denied = await as(f.target, { org: f.org, project: f.p });
      expect(await denied(projectList, { id: organizationId(f.org), first: 10 })).toEqual({
        data: { projects: emptyPage },
      });
      await removeProject(f.r, f.other);
      const empty = await as(f.foreignOwner, { org: f.other });
      expect(await empty(projectList, { id: organizationId(f.other), first: 10 })).toEqual({
        data: { projects: emptyPage },
      });
    });

    it("SC-e5b9 SC-h8v6 SC-p8v4 does not distinguish a forbidden, missing or deleted project", async () => {
      const denied = await as(f.target, { org: f.org, project: f.p });
      const { result, texts } = await statements(() => denied(selected));
      expect(result).toEqual({ data: { chosen: null } });
      expect(texts).toEqual([]);

      const claims = await admit(f.second, { org: f.org, project: f.q });
      expect((await request(claims)(selected)).data.chosen.id).toBe(projectId(f.q));
      const missing = { ...claims, project: { ...claims.project!, id: randomUUID() } };
      expect(await request(missing)(selected)).toEqual(result);
      await removeProject(f.q);
      expect(await request(claims)(selected)).toEqual(result);
    });

    it("SC-c8u3 a deleted project is not restored from an issued context", async () => {
      const execute = await as(f.second, { org: f.org, project: f.p });
      const id = organizationId(f.org);
      expect((await execute(selected)).data.chosen.id).toBe(projectId(f.p));
      expect((await execute(projectList, { id, first: 10 })).data.projects.totalCount).toBe(2);
      await removeProject(f.p);
      expect(await execute(selected)).toEqual({ data: { chosen: null } });
      const { data } = await execute(projectList, { id, first: 10 });
      expect(ids(data.projects)).toEqual([projectId(f.q)]);
      expect(data.projects.totalCount).toBe(1);
    });

    it("SC-r4n2 SC-w6n3 reads the renamed project by ID beside an independent authorization check", async () => {
      await assign(f.target, f.org, f.projectP, readable());
      const execute = await as(f.target, { org: f.org, project: f.p });
      expect((await execute(selected)).data.chosen.name).toBe(f.p);
      const name = "renamed-" + f.p.slice(-12);
      await store.project.update(
        { id: f.p, organizationId: f.org, name: f.p },
        { name, displayName: "Renamed" },
      );
      const { data, errors } = await execute(
        `query ($input: AuthorizeInput!) {
          chosen: currentProject { id name displayName }
          can: authorizationCheck(input: $input) { allowed }
          me: currentUser { id }
        }`,
        {
          input: {
            organizationId: organizationId(f.org),
            domain: "org",
            resource: "org.profile",
            action: "read",
          },
        },
      );
      expect(errors).toBeUndefined();
      expect(data).toEqual({
        chosen: { id: projectId(f.p), name, displayName: "Renamed" },
        can: { allowed: false },
        me: { id: encodeGlobalIdByType(f.target, GlobalIdEntity.User) },
      });
    });
  });
});
