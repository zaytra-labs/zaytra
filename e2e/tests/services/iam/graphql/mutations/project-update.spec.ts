import { randomUUID } from "node:crypto";
import {
  Action,
  CheckAccessDocument,
  CurrentProjectDocument,
  ProjectsDocument,
  ProjectUpdateDocument,
} from "../../../../../codegen/graphql.js";
import { query } from "../../../../../fixtures/database.js";
import { DELIVERY } from "../../../../../fixtures/events.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { inWindow } from "../../../../../fixtures/media.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { projectState } from "../../../../../fixtures/project.js";
import { session } from "../../../../../fixtures/session.js";
import { test } from "../../../../../fixtures/api.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-e6t8",
    surface: "Mutation.projectUpdate",
    aspect: "error",
    title: "concurrent renames to the same free slug leave one project unchanged",
  },
  async ({ request, endpoints }) => {
    const owners = await Promise.all([session(request, endpoints), session(request, endpoints)]);
    const identity = { name: `shared-${randomUUID()}`, displayName: "Shared" };
    const results = await Promise.all(
      owners.map(
        async ({ project, headers }) =>
          (
            await graphql(
              request,
              endpoints.gateway,
              ProjectUpdateDocument,
              { projectId: project.id, operations: { identity } },
              headers,
            )
          ).projectUpdate,
      ),
    );
    expect(results.filter((result) => result.project)).toHaveLength(1);
    for (const [index, result] of results.entries()) {
      const owner = owners[index];
      if (result.project) {
        expect(result.userErrors).toEqual([]);
        expect(result.project).toEqual({ id: owner.project.id, ...identity });
      } else {
        expect(result.userErrors).toMatchObject([
          { code: "DUPLICATE_VALUE", field: ["operations", "identity", "name"] },
        ]);
        const current = await graphql(
          request,
          endpoints.gateway,
          CurrentProjectDocument,
          {},
          owner.headers,
        );
        expect(current.currentProject).toMatchObject(owner.project);
      }
    }
  },
);

zaytraTest(
  {
    sc: ["SC-r8p3", "SC-y1f7", "SC-k3x8"],
    surface: "Mutation.projectUpdate",
    aspect: "validation",
    title: "only a complete valid identity is accepted and a refusal changes no field",
  },
  async ({ request, endpoints }) => {
    const { headers, project, suffix } = await session(request, endpoints);
    const { business } = endpoints.databases;
    const before = await projectState(business, project.name);
    const update = (operations: unknown) =>
      graphqlResponse<
        { projectUpdate: { userErrors: { code: string; field: string[] }[] } },
        unknown
      >(
        request,
        endpoints.gateway,
        `mutation ($projectId: ID!, $operations: ProjectUpdateInput!) {
          projectUpdate(projectId: $projectId, operations: $operations) {
            userErrors { code field }
          }
        }`,
        { projectId: project.id, operations },
        headers,
      );
    const identity = { name: `valid-${suffix}`, displayName: "Valid" };
    for (const operations of [
      {},
      { identity: { name: identity.name } },
      { identity: { displayName: identity.displayName } },
      { identity, contact: { email: "owner@example.test" } },
      { identity, brand: { color: "#000000" } },
      { identity, language: "en" },
      { identity, defaults: { currency: "EUR" } },
    ]) {
      const { body } = await update(operations);
      const label = JSON.stringify(operations);
      expect(body?.errors?.length, label).toBeGreaterThan(0);
      expect(body?.data?.projectUpdate, label).toBeUndefined();
      expect(await projectState(business, project.name), label).toEqual(before);
    }
    for (const displayName of ["   ", "a".repeat(256)]) {
      const { body } = await update({ identity: { ...identity, displayName } });
      expect(body?.data?.projectUpdate.userErrors).toMatchObject([
        { code: "INVALID_INPUT", field: ["operations", "identity", "displayName"] },
      ]);
      expect(await projectState(business, project.name)).toEqual(before);
    }
    expect(await projectState(business, identity.name)).toBeUndefined();
  },
);

zaytraTest(
  {
    sc: ["SC-f8z3", "SC-t1m4"],
    surface: "Mutation.projectUpdate",
    aspects: ["happy-path", "idempotency"],
    title: "a repeated display name change leaves one audit record without either value",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(120_000);
    const { headers, project, suffix } = await session(request, endpoints);
    const { business } = endpoints.databases;
    const { id } = await projectState(business, project.name);
    const displayName = `Private ${suffix}`;
    const update = async () =>
      (
        await graphql(
          request,
          endpoints.gateway,
          ProjectUpdateDocument,
          {
            projectId: project.id,
            operations: { identity: { name: project.name, displayName } },
          },
          headers,
        )
      ).projectUpdate;
    const first = await inWindow(0, update);
    expect(first).toMatchObject({
      project: { ...project, displayName },
      operationResults: [{ applied: true, entityId: project.id }],
      userErrors: [],
    });
    const { updated_at: updatedAt } = await projectState(business, project.name);
    expect(await inWindow(0, update)).toEqual(first);
    // A new command without a changed field answers differently and is not audited.
    expect((await inWindow(1, update)).operationResults).toMatchObject([{ applied: false }]);
    expect((await projectState(business, project.name)).updated_at).toEqual(updatedAt);
    expect(
      await query(
        business,
        "SELECT event_id FROM public.domain_events WHERE subject_id=$1 AND event_type='projectUpdated'",
        [id],
      ),
    ).toHaveLength(1);
    const records = () =>
      query(
        business,
        `SELECT o.changes FROM audit.audit_entries e
         JOIN audit.audit_operations o ON o.event_id=e.event_id
         WHERE e.aggregate_id=$1 AND e.command='projectUpdate'`,
        [id],
      );
    await expect.poll(async () => (await records()).length, DELIVERY).toBe(1);
    const [{ changes }] = await records();
    expect(changes).toMatchObject([
      { path: "displayName", before: { state: "OMITTED" }, after: { state: "OMITTED" } },
    ]);
    expect(changes).toHaveLength(1);
    expect(JSON.stringify(changes)).not.toContain(displayName);
    expect(JSON.stringify(changes)).not.toContain(project.displayName);
  },
);

zaytraTest(
  {
    sc: ["SC-pc11", "SC-v6s4"],
    surfaces: ["Mutation.projectUpdate", "Query.projects"],
    aspect: "happy-path",
    title: "a rename keeps every assignment and readers never see a mixed identity",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const { gateway, databases } = endpoints;
    const group = await membership(request, endpoints);
    const { owner, id: organizationId } = group;
    const { domain } = await group.project();
    const viewer = await memberSession(request, endpoints);
    const reader = await memberSession(request, endpoints);
    await group.invite(viewer.user.email!, domain, "viewer");
    await group.invite(reader.user.email!, "org", "admin");
    const assignments = () =>
      query(
        databases.business,
        "SELECT id,user_id,role_id,granted_at FROM iam.user_role WHERE domain=$1 ORDER BY id",
        [domain],
      );
    const decisions = () =>
      Promise.all(
        [
          { account: owner, resource: "project.data", action: Action.Admin },
          { account: viewer, resource: "project.profile", action: Action.Read },
          { account: viewer, resource: "project.profile", action: Action.Write },
        ].map(async ({ account, resource, action }) => {
          const { check } = await graphql(
            request,
            gateway,
            CheckAccessDocument,
            { input: { organizationId, domain, resource, action } },
            { authorization: account.headers.authorization },
          );
          return check.allowed;
        }),
      );
    const before = await assignments();
    expect(before).toHaveLength(2);
    expect(await decisions()).toEqual([true, true, false]);

    const identities = Array.from({ length: 6 }, (_, i) => ({
      name: `version-${i}-${owner.suffix}`,
      displayName: `Version ${i}`,
    }));
    const original = { name: owner.project.name, displayName: owner.project.displayName };
    const complete = [original, ...identities];
    let renaming = true;
    const rename = async () => {
      let { name } = original;
      try {
        for (const identity of identities) {
          const { projectUpdate } = await graphql(
            request,
            gateway,
            ProjectUpdateDocument,
            { projectId: owner.project.id, operations: { identity } },
            { ...owner.headers, "x-project-name": name },
          );
          expect(projectUpdate.userErrors).toEqual([]);
          expect(projectUpdate.project).toEqual({ id: owner.project.id, ...identity });
          name = identity.name;
        }
      } finally {
        renaming = false;
      }
    };
    const seen: { name: string; displayName: string }[] = [];
    const observe = async () => {
      do {
        const { projects } = await graphql(
          request,
          gateway,
          ProjectsDocument,
          { organizationId },
          { authorization: reader.headers.authorization, "x-organization-id": organizationId },
        );
        expect(projects.edges).toHaveLength(1);
        const { id, name, displayName } = projects.edges[0]!.node;
        expect(id).toBe(owner.project.id);
        seen.push({ name, displayName });
      } while (renaming);
    };
    await Promise.all([rename(), observe()]);
    expect(new Set(seen.map(({ name }) => name)).size, "reads overlap the renames").toBeGreaterThan(
      1,
    );
    for (const identity of seen) {
      expect(complete).toContainEqual(identity);
    }
    expect(await assignments()).toEqual(before);
    expect(await decisions()).toEqual([true, true, false]);
  },
);
