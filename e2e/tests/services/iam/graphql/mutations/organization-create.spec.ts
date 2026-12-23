import { encodeGlobalIdByType, GlobalIdEntity, parseGlobalId } from "@zaytra/graphql-global-id";
import { randomUUID } from "node:crypto";
import {
  OrganizationCreateDocument,
  OrganizationDeleteDocument,
  OrganizationVisibilityDocument,
  ProjectCreateDocument,
  type OrganizationCreateInput,
} from "../../../../../codegen/graphql.js";
import { query } from "../../../../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { inWindow } from "../../../../../fixtures/media.js";
import { platformUser, session } from "../../../../../fixtures/session.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";
import { withBlockedMediaInsert } from "../../../../../fixtures/project.js";

zaytraTest(
  {
    sc: ["SC-oc24", "SC-oc25", "SC-oc26"],
    surface: "Mutation.organizationCreate",
    aspect: "tenant-isolation",
    title: "a pending organization reserves its name without granting access",
  },
  async ({ request, endpoints }) => {
    const {
      gateway,
      databases: { business },
    } = endpoints;
    const owner = await session(request, endpoints);
    const headers = { authorization: `Bearer ${owner.token}` };
    const input = { name: `pending-org-${owner.suffix}`, displayName: "Pending organization" };
    const create = async (displayName: string) =>
      (
        await graphql(
          request,
          gateway,
          OrganizationCreateDocument,
          {
            input: { ...input, displayName },
          },
          headers,
        )
      ).organizationCreate;
    const read = async (id: string) =>
      await graphql(request, gateway, OrganizationVisibilityDocument, { id }, headers);
    const resolve = (organizationId: string) =>
      request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
        headers: { authorization: `Bearer ${endpoints.resolverToken}` },
        data: { accessToken: owner.token, organizationId, requestId: randomUUID() },
      });

    const result = await withBlockedMediaInsert(
      business,
      () => create(input.displayName),
      async () => {
        const [pending] = await query(
          business,
          "SELECT id, provisioning FROM iam.organization WHERE name = $1 AND deleted_at IS NULL",
          [input.name],
        );
        expect(pending.provisioning).toBe(true);
        const organizationId = encodeGlobalIdByType(pending.id, GlobalIdEntity.Organization);
        expect(await read(organizationId)).toMatchObject({
          organization: null,
          organizations: { edges: [{ node: { id: owner.organizationId } }], totalCount: 1 },
        });
        expect((await resolve(organizationId)).status()).toBe(403);
        const deletion = (
          await graphqlResponse(
            request,
            gateway,
            OrganizationDeleteDocument,
            { organizationId, handle: input.name, commandKey: randomUUID() },
            { ...headers, "x-organization-id": organizationId },
          )
        ).response;
        expect(deletion.status()).toBe(403);
        expect((await deletion.json()).errors).toMatchObject([
          { extensions: { code: "ADMIN_CONTEXT_SCOPE_INVALID" } },
        ]);
        const denied = (
          await graphqlResponse(
            request,
            gateway,
            ProjectCreateDocument,
            { input: { organizationId, name: input.name, displayName: "Too early" } },
            { ...headers, "x-organization-id": organizationId },
          )
        ).response;
        expect(denied.status()).toBe(403);
        expect((await denied.json()).errors).toMatchObject([
          { extensions: { code: "ADMIN_CONTEXT_SCOPE_INVALID" } },
        ]);
        expect(
          await query(business, "SELECT id FROM iam.project WHERE organization_id = $1", [
            pending.id,
          ]),
        ).toEqual([]);
        expect(await create("Competing organization")).toMatchObject({
          organization: null,
          userErrors: [{ code: "ORGANIZATION_CREATE_FAILED" }],
        });
      },
    );

    expect(result.userErrors).toEqual([]);
    const id = result.organization!.id;
    const visible = await read(id);
    expect(visible.organization).toMatchObject({ id, name: input.name });
    expect(visible.organizations.totalCount).toBe(2);
    expect(visible.organizations.edges.map(({ node }) => node.id)).toContain(id);
    expect((await resolve(id)).status()).toBe(200);
  },
);

type Fixtures = Parameters<Parameters<typeof zaytraTest>[1]>[0];
type Stand = Pick<Fixtures, "request" | "endpoints">;

async function createOrganization(
  { request, endpoints }: Stand,
  input: OrganizationCreateInput,
  auth: Record<string, string>,
) {
  const { organizationCreate } = await graphql(
    request,
    endpoints.gateway,
    OrganizationCreateDocument,
    { input },
    auth,
  );
  return organizationCreate;
}

/** The organizations with one of the names, each with its access and its Media group. */
const organizationsNamed = (business: string, names: readonly string[]) =>
  query(
    business,
    `SELECT o.id,o.name,o.display_name,o.updated_at,o.deleted_at,
       ARRAY(SELECT m.id||':'||m.user_id FROM iam.organization_member m
         WHERE m.organization_id=o.id ORDER BY 1) AS members,
       ARRAY(SELECT r.id||':'||r.domain||':'||r.name FROM iam.role r
         WHERE r.organization_id=o.id ORDER BY 1) AS roles,
       ARRAY(SELECT p.role_id||':'||p.resource||':'||p.action FROM iam.role_permission p
         JOIN iam.role r ON r.id=p.role_id WHERE r.organization_id=o.id ORDER BY 1) AS grants,
       ARRAY(SELECT u.id||':'||u.user_id||':'||u.role_id FROM iam.user_role u
         WHERE u.organization_id=o.id ORDER BY 1) AS assignments,
       ARRAY(SELECT g.id FROM media.asset_groups g
         WHERE g.owner_type='organization' AND g.owner_id=o.id::text ORDER BY 1) AS groups
     FROM iam.organization o WHERE o.name=ANY($1) ORDER BY o.id`,
    [names],
  );

const membershipsOf = (business: string, userId: string) =>
  query(business, "SELECT organization_id FROM iam.organization_member WHERE user_id=$1", [
    parseGlobalId(userId).id,
  ]);

zaytraTest(
  {
    sc: ["SC-oc13", "SC-oc14", "SC-cr16"],
    surface: "Mutation.organizationCreate",
    aspects: ["validation", "happy-path", "idempotency"],
    title: "a valid name creates one complete organization and an invalid one creates nothing",
  },
  async ({ request, endpoints }) => {
    const stand = { request, endpoints };
    const { business } = endpoints.databases;
    const { user, auth } = await platformUser(request, endpoints);
    const suffix = randomUUID();
    const invalid = [
      "ab",
      `Acme-${suffix}`,
      `acme ${suffix}`,
      `-acme-${suffix}`,
      `acme-${suffix}-`,
      "a".repeat(65),
    ];
    for (const name of invalid) {
      const refused = await createOrganization(stand, { name, displayName: "Acme" }, auth);
      expect(refused.organization, name).toBeNull();
      expect(refused.userErrors[0], name).toMatchObject({
        code: "INVALID_INPUT",
        field: ["input", "name"],
      });
    }
    const name = `acme-42-${suffix}`;
    for (const displayName of ["   ", "a".repeat(257)]) {
      const refused = await createOrganization(stand, { name, displayName }, auth);
      expect(refused.organization).toBeNull();
      expect(refused.userErrors[0]).toMatchObject({ field: ["input", "displayName"] });
    }
    expect(await organizationsNamed(business, [...invalid, name])).toEqual([]);
    expect(await membershipsOf(business, user.id)).toEqual([]);

    const command = { name, displayName: "  Acme  ", commandKey: randomUUID() };
    const created = await createOrganization(stand, command, auth);
    expect(created.userErrors).toEqual([]);
    const stored = await organizationsNamed(business, [name]);
    expect(stored).toMatchObject([
      { name, display_name: "Acme", deleted_at: null, groups: [expect.any(String)] },
    ]);
    const [{ id, members, roles, assignments }] = stored;
    expect(created.organization!.id).toBe(encodeGlobalIdByType(id, GlobalIdEntity.Organization));
    const userId = parseGlobalId(user.id).id;
    expect(members).toEqual([expect.stringMatching(new RegExp(`:${userId}$`))]);
    expect(roles.map((role: string) => role.split(":").slice(1).join(":")).sort()).toEqual([
      "org:admin",
      "org:member",
    ]);
    const adminRole = roles.find((role: string) => role.endsWith(":admin")).split(":")[0];
    expect(assignments).toEqual([expect.stringMatching(new RegExp(`:${userId}:${adminRole}$`))]);

    // The client key makes the repeat the same command in any later window.
    const repeated = await inWindow(10, () => createOrganization(stand, command, auth));
    expect(repeated).toEqual(created);
    expect(await organizationsNamed(business, [name])).toEqual(stored);
  },
);

zaytraTest(
  {
    sc: ["SC-oc15", "SC-v8jd", "SC-x3kn"],
    surface: "Mutation.organizationCreate",
    aspects: ["error", "tenant-isolation"],
    title: "a name belongs to one organization, also in a race and after its deletion",
  },
  async ({ request, endpoints }) => {
    const stand = { request, endpoints };
    const { business } = endpoints.databases;
    const contenders = await Promise.all([
      platformUser(request, endpoints),
      platformUser(request, endpoints),
    ]);
    const suffix = randomUUID();
    const contested = `contested-${suffix}`;
    const attempts = await Promise.all(
      contenders.map(({ auth }, index) =>
        createOrganization(stand, { name: contested, displayName: `Contender ${index}` }, auth),
      ),
    );
    const winner = attempts.findIndex(({ organization }) => organization);
    expect(attempts.filter(({ organization }) => organization)).toHaveLength(1);
    const taken = {
      organization: null,
      userErrors: [{ code: "ORGANIZATION_CREATE_FAILED" }],
    };
    expect(attempts[1 - winner]).toMatchObject(taken);
    const loser = contenders[1 - winner]!;
    const before = await organizationsNamed(business, [contested]);
    expect(before).toMatchObject([
      { display_name: `Contender ${winner}`, groups: [expect.any(String)] },
    ]);
    expect(before[0].members).toHaveLength(1);

    const second = { name: contested, displayName: "Second" };
    expect(await createOrganization(stand, second, loser.auth)).toMatchObject(taken);
    expect(await organizationsNamed(business, [contested])).toEqual(before);

    const retired = `retired-${suffix}`;
    await query(
      business,
      `INSERT INTO iam.organization(name,display_name,lifecycle_state,deleted_at)
       VALUES ($1,'Retired','PURGED',now())`,
      [retired],
    );
    const deleted = await organizationsNamed(business, [retired]);
    expect(deleted).toMatchObject([{ members: [], groups: [] }]);
    const reuse = { name: retired, displayName: "Reused" };
    expect(await createOrganization(stand, reuse, loser.auth)).toMatchObject(taken);
    expect(await organizationsNamed(business, [retired])).toEqual(deleted);
    expect(await membershipsOf(business, loser.user.id)).toEqual([]);
  },
);
