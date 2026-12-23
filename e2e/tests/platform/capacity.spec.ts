import type { APIRequestContext } from "@playwright/test";
import { parseGlobalId } from "@zaytra/graphql-global-id";
import { randomUUID } from "node:crypto";
import { OrganizationCreateDocument, ProjectCreateDocument } from "../../codegen/graphql.js";
import { test } from "../../fixtures/api.js";
import { query } from "../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../fixtures/graphql.js";
import { membership } from "../../fixtures/membership.js";
import { proposeTo, recipientAccount } from "../../fixtures/ownership.js";
import { platformUser, session } from "../../fixtures/session.js";
import { expect, zaytraTest } from "../../fixtures/testing.js";

async function invitationFor(
  request: APIRequestContext,
  gateway: string,
  headers: Record<string, string>,
  handle: string,
) {
  const response = (
    await graphqlResponse(
      request,
      gateway,
      "query Invitations { ownershipOffers { id handle kind } }",
      {},
      headers,
    )
  ).response;
  const body = await response.json();
  expect(body.errors).toBeUndefined();
  const offer = body.data.ownershipOffers.find(
    (o: { kind: string; handle: string }) => o.kind === "INVITATION" && o.handle === handle,
  );
  expect(offer).toBeDefined();
  return offer.id as string;
}

zaytraTest(
  {
    sc: ["SC-gvg1", "SC-ent1"],
    surfaces: ["Mutation.projectCreate", "Query.organizationCapacity"],
    aspects: ["happy-path", "validation"],
    title: "direct provisioning, last project slot and owner reports",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(90000);
    const owner = await session(request, endpoints);
    const { business, zaytra_dbos } = endpoints.databases;
    const id = parseGlobalId(owner.organizationId).id;
    const create = async () =>
      (
        await graphql(
          request,
          endpoints.gateway,
          ProjectCreateDocument,
          {
            input: {
              name: "slot-" + randomUUID(),
              organizationId: owner.organizationId,
              displayName: "Reserved",
            },
          },
          owner.headers,
        )
      ).projectCreate;
    for (let i = 0; i < 3; i++) {
      expect((await create()).userErrors).toEqual([]);
    }
    const race = await Promise.all([create(), create()]);
    expect(race.filter((p) => p.project)).toHaveLength(1);
    expect(race.flatMap((p) => p.userErrors.map((e) => e.code))).toEqual(["LIMIT_EXCEEDED"]);
    expect(
      await query(
        business,
        "select count(*)::int n from iam.project where organization_id=$1 and deleted_at is null and not provisioning",
        [id],
      ),
    ).toEqual([{ n: 5 }]);
    await expect
      .poll(
        () =>
          query(
            business,
            "select event_type from public.domain_events where subject_id=$1 and event_type in ('operations.entitlementsApplied','organization.activated') order by event_type",
            [id],
          ),
        { timeout: 45000 },
      )
      .toEqual([
        { event_type: "operations.entitlementsApplied" },
        { event_type: "organization.activated" },
      ]);
    expect(
      await query(
        zaytra_dbos,
        "select queue_name from dbos.workflow_status where attributes->>'zaytraOperation'='iam.organizationCreate' and queue_name is not null",
      ),
    ).toEqual([]);
    expect(
      (
        await query(
          zaytra_dbos,
          "select queue_name from dbos.workflow_status where attributes->>'zaytraOperation'='operations.applyEntitlements' and queue_name='aggregate_mutations'",
        )
      ).length,
    ).toBeGreaterThan(0);
    await expect
      .poll(
        async () =>
          (
            await query(
              business,
              "select sample from operations.observation where key='iam.projects' and target=$1",
              [id],
            )
          )[0]?.sample.value,
        { timeout: 45000 },
      )
      .toBe(5);
    const res = (
      await graphqlResponse(
        request,
        endpoints.gateway,
        "query Capacity {organizationCapacity {key kind value reserved limit stale}}",
        {},
        owner.headers,
      )
    ).response;
    expect(await res.json()).toMatchObject({
      data: {
        organizationCapacity: expect.arrayContaining([
          expect.objectContaining({
            key: "iam.projects",
            kind: "GAUGE",
            value: 5,
            reserved: 0,
            limit: 5,
            stale: false,
          }),
          expect.objectContaining({ key: "iam.members", kind: "GAUGE" }),
          expect.objectContaining({ key: "iam.applicationUsers", kind: "GAUGE" }),
          expect.objectContaining({ key: "media.storageBytes", kind: "GAUGE" }),
          expect.objectContaining({ key: "media.maxFileBytes", kind: "MAX" }),
        ]),
      },
    });
  },
);

zaytraTest(
  {
    sc: "SC-own1",
    surfaces: ["Mutation.organizationCreate", "Query.ownershipOffers"],
    aspect: "happy-path",
    title: "creation and invited acceptance compete for the last owner slot",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(90000);
    const { auth, user } = await platformUser(request, endpoints);
    const db = endpoints.databases.business;
    const uid = parseGlobalId(user.id).id;
    await query(db, "update iam.auth_user set email_verified=true where id=$1", [uid]);
    const create = async (name: string, invitationId?: string) =>
      (
        await graphql(
          request,
          endpoints.gateway,
          OrganizationCreateDocument,
          { input: { name, displayName: "Example", invitationId, commandKey: randomUUID() } },
          auth,
        )
      ).organizationCreate;
    for (let i = 0; i < 4; i++) {
      expect((await create("org-" + randomUUID())).userErrors).toEqual([]);
    }
    const handle = "offer-" + randomUUID();
    await query(
      db,
      "insert into iam.owner_invitation(email,handle,display_name,profile_code,initiator) values($1,$2,'Example','free','test') returning id",
      [user.email, handle],
    );
    const invitationId = await invitationFor(request, endpoints.gateway, auth, handle);
    const race = await Promise.all([create(handle, invitationId), create("org-" + randomUUID())]);
    expect(race.filter((o) => o.organization)).toHaveLength(1);
    expect(race.flatMap((o) => o.userErrors.map((e) => e.code))).toEqual(["LIMIT_EXCEEDED"]);
  },
);

zaytraTest(
  {
    sc: ["SC-ow11", "SC-ow15"],
    surfaces: ["Mutation.proposeOwnership", "Mutation.organizationUpdate"],
    aspects: ["idempotency", "auth-forbidden"],
    title: "a fresh session accepts a proposal once and replays the grouped result",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(90000);
    const group = await membership(request, endpoints);
    const { id, update } = group;
    const db = endpoints.databases.business;
    const recipient = await recipientAccount(request, endpoints);
    const proposalId = await proposeTo(request, endpoints, group, recipient);
    const accept = (auth: Record<string, string>, commandKey: string) =>
      update(
        { fields: { displayName: "Accepted" }, ownership: { proposalId, commandKey } },
        { ...auth, "x-organization-id": id },
      );
    expect((await accept(recipient.auth, randomUUID())).userErrors[0].code).toBe(
      "REAUTHENTICATION_REQUIRED",
    );
    const auth = await recipient.reauthenticate();
    for (const key of ["", "   ", "k".repeat(201)]) {
      expect((await accept(auth, key)).userErrors).toMatchObject([
        { field: ["operations", "ownership", "commandKey"] },
      ]);
    }
    const key = randomUUID();
    const result = await accept(auth, key);
    expect(result.userErrors).toEqual([]);
    expect(await accept(auth, key)).toEqual(result);
    expect((await accept(auth, randomUUID())).userErrors).toMatchObject([
      { code: "STALE_PROPOSAL", field: ["operations", "ownership", "proposalId"] },
    ]);
    expect(
      await query(
        db,
        "select user_id from iam.organization_member where organization_id=$1 and is_owner",
        [parseGlobalId(id).id],
      ),
    ).toEqual([{ user_id: parseGlobalId(recipient.user.id).id }]);
    expect(
      await query(
        db,
        "select event_id from public.domain_events where subject_id=$1 and event_type='organization.ownerChanged'",
        [parseGlobalId(id).id],
      ),
    ).toHaveLength(1);
  },
);

zaytraTest(
  {
    sc: "SC-own3",
    surfaces: ["Mutation.proposeOwnership", "Mutation.organizationUpdate"],
    aspect: "idempotency",
    title: "two acceptances compete for one slot and the winner is replayable",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(120000);
    const db = endpoints.databases.business;
    const recipient = await recipientAccount(request, endpoints);
    const uid = parseGlobalId(recipient.user.id).id;
    for (let n = 0; n < 4; n++) {
      const result = await graphql(
        request,
        endpoints.gateway,
        OrganizationCreateDocument,
        {
          input: {
            name: "owned-" + randomUUID(),
            displayName: "Existing",
            commandKey: randomUUID(),
          },
        },
        recipient.auth,
      );
      expect(result.organizationCreate.userErrors).toEqual([]);
    }
    const groups = [await membership(request, endpoints), await membership(request, endpoints)];
    const proposals = await Promise.all(
      groups.map((group) => proposeTo(request, endpoints, group, recipient)),
    );
    const auth = await recipient.reauthenticate();
    const accepts = groups.map(({ id, update }, index) => {
      const commandKey = randomUUID();
      return () =>
        update(
          {
            fields: { displayName: "New owner" },
            ownership: { proposalId: proposals[index]!, commandKey },
          },
          { ...auth, "x-organization-id": id },
        );
    });
    const results = await Promise.all(accepts.map((accept) => accept()));
    expect(results.filter((result) => result.organization)).toHaveLength(1);
    expect(results.flatMap((result) => result.userErrors.map((e) => e.code))).toEqual([
      "LIMIT_EXCEEDED",
    ]);
    const winner = results.findIndex((result) => !!result.organization);
    expect(await accepts[winner]!()).toEqual(results[winner]);
    expect(
      await query(
        db,
        "select count(*)::int as n from iam.organization_member m join iam.organization o on o.id=m.organization_id where m.user_id=$1 and m.is_owner and o.deleted_at is null",
        [uid],
      ),
    ).toEqual([{ n: 5 }]);
    for (const [index, group] of groups.entries()) {
      const org = parseGlobalId(group.id).id;
      const won = index === winner;
      expect(
        await query(
          db,
          "select m.user_id,o.display_name from iam.organization_member m join iam.organization o on o.id=m.organization_id where m.organization_id=$1 and m.is_owner",
          [org],
        ),
      ).toEqual([
        {
          user_id: won ? uid : parseGlobalId(group.owner.user.id).id,
          display_name: won ? "New owner" : "Migration",
        },
      ]);
      expect(
        await query(
          db,
          "select event_id from public.domain_events where subject_id=$1 and event_type='organization.ownerChanged'",
          [org],
        ),
      ).toHaveLength(won ? 1 : 0);
    }
  },
);

zaytraTest(
  {
    sc: ["SC-oc27", "SC-oc29"],
    surfaces: ["Mutation.organizationCreate", "Query.ownershipOffers"],
    aspects: ["recovery", "idempotency"],
    title: "a missing profile cancels provisioning, reopens the offer and releases its handle",
  },
  async ({ request, endpoints }) => {
    const db = endpoints.databases.business;
    const { auth, user } = await recipientAccount(request, endpoints);
    const handle = "offer-" + randomUUID();
    const code = "draft-" + randomUUID();
    await query(
      db,
      "insert into iam.owner_invitation(email,handle,display_name,profile_code,initiator) values($1,$2,'Example',$3,'test')",
      [user.email, handle, code],
    );
    const invitationId = await invitationFor(request, endpoints.gateway, auth, handle);
    const create = async (commandKey: string) =>
      (
        await graphql(
          request,
          endpoints.gateway,
          OrganizationCreateDocument,
          { input: { name: handle, displayName: "Example", invitationId, commandKey } },
          auth,
        )
      ).organizationCreate;
    for (const value of ["", "  ", "a".repeat(201)]) {
      expect((await create(value)).userErrors).toMatchObject([{ field: ["input", "commandKey"] }]);
    }
    const key = randomUUID();
    const result = await create(key);
    expect(result.userErrors).toMatchObject([{ code: "UNKNOWN_PROFILE" }]);
    expect(await create(key)).toEqual(result);
    const rows = await query(
      db,
      "select o.id,o.lifecycle_state,a.cancelled from iam.organization o join operations.assignment a on a.target=o.id::text and a.provision=o.provision_id where o.name=$1 and o.deleted_at is not null",
      [handle],
    );
    expect(rows).toMatchObject([{ lifecycle_state: "CANCELLED", cancelled: true }]);
    expect(
      await query(
        db,
        "select event_id from public.domain_events where subject_id=$1 and event_type in ('operations.entitlementsApplied','organization.activated')",
        [rows[0].id],
      ),
    ).toEqual([]);
    expect(await invitationFor(request, endpoints.gateway, auth, handle)).toBe(invitationId);
    await query(
      db,
      "update iam.owner_invitation set profile_code='free' where handle=$1 and accepted_by is null",
      [handle],
    );
    expect((await create(randomUUID())).userErrors).toEqual([]);
    expect(
      await query(db, "select id from iam.organization where name=$1 and deleted_at is null", [
        handle,
      ]),
    ).toHaveLength(1);
  },
);

zaytraTest(
  {
    sc: "SC-zx31",
    surface: "Mutation.organizationCreate",
    aspect: "happy-path",
    title: "32 direct parents can all wait for queued assignments",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(180000);
    const { business, zaytra_dbos } = endpoints.databases;
    const users = [];
    for (let i = 0; i < 8; i++) {
      users.push(await platformUser(request, endpoints));
    }
    const prefix = "batch-" + randomUUID();
    await query(business, "update iam.auth_user set email_verified=true where id=any($1)", [
      users.map((u) => parseGlobalId(u.user.id).id),
    ]);
    const inputs = [];
    for (let i = 0; i < 32; i++) {
      const name = prefix + "-" + i;
      const { user, auth } = users[i % 8]!;
      if (i % 2) {
        await query(
          business,
          "insert into iam.owner_invitation(email,handle,display_name,profile_code,initiator) values($1,$2,'Batch','free','test') returning id",
          [user.email, name],
        );
      }
      const invitationId =
        i % 2 ? await invitationFor(request, endpoints.gateway, auth, name) : undefined;
      inputs.push({
        auth,
        input: { name, displayName: "Batch", commandKey: randomUUID(), invitationId },
      });
    }
    const results = await Promise.all(
      inputs.map(({ auth, input }) =>
        graphql(request, endpoints.gateway, OrganizationCreateDocument, { input }, auth),
      ),
    );
    expect(results.flatMap((r) => r.organizationCreate.userErrors)).toEqual([]);
    expect(
      await query(
        business,
        "select count(*)::int n from iam.organization o join operations.assignment a on a.target=o.id::text where o.name like $1 and not o.provisioning",
        [prefix + "-%"],
      ),
    ).toEqual([{ n: 32 }]);
    expect(
      await query(
        zaytra_dbos,
        "select queue_name from dbos.workflow_status where attributes->>'zaytraOperation'='iam.organizationCreate' and queue_name is not null",
      ),
    ).toEqual([]);
  },
);

zaytraTest(
  {
    sc: ["SC-axr7", "SC-q4py"],
    surfaces: ["Query.organizationCapacity", "Query.adminExtensions"],
    aspects: ["happy-path", "auth-forbidden"],
    title: "an owner sees organization capacity and built-in Billing without a project",
  },
  async ({ request, endpoints }) => {
    test.skip(!!process.env.M4_MOCK_ORIGINS, "Runs on the platform-only topology");
    const { auth } = await platformUser(request, endpoints);
    const created = await graphql(
      request,
      endpoints.gateway,
      OrganizationCreateDocument,
      {
        input: { name: "workspace-" + randomUUID(), displayName: "Platform only" },
      },
      auth,
    );
    expect(created.organizationCreate.userErrors).toEqual([]);
    const id = created.organizationCreate.organization!.id;
    const endpoint = endpoints.gateway + "/graphql";
    const workspace = (
      await graphqlResponse(
        request,
        endpoints.gateway,
        "query WithoutProject { adminExtensions { scope key } organizationCapacity { key } }",
        {},
        { ...auth, "x-organization-id": id },
      )
    ).response;
    const result = await workspace.json();
    expect(result.errors).toBeUndefined();
    expect(result.data.adminExtensions).toEqual([
      { scope: "organization", key: "service:billing" },
    ]);
    expect(result.data.organizationCapacity).toContainEqual({ key: "iam.members" });
    const headers = { ...auth, "x-zaytra-owner-recovery": "1" };
    const list = await request.post(endpoint, { headers, data: { operation: "list" } });
    expect(list.status()).toBe(200);
    expect(await list.json()).toEqual({ organizations: [] });
    const denied = await request.post(endpoint, {
      headers,
      data: { operation: "balance", organizationId: id },
    });
    expect(denied.status()).toBe(403);
    const mixed = await request.post(endpoint, {
      headers: { ...headers, "x-organization-id": id },
      data: { operation: "list" },
    });
    expect(mixed.status()).toBe(403);
  },
);
