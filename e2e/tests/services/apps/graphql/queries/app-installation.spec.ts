import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import {
  Action,
  AppInstallationAdministrationDocument,
  AppReadinessCheckDocument,
  CreateAccessRoleDocument,
} from "../../../../../codegen/graphql.js";
import { test } from "../../../../../fixtures/api.js";
import { query } from "../../../../../fixtures/database.js";
import { installProvider } from "../../../../../fixtures/delivery.js";
import { graphql } from "../../../../../fixtures/graphql.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { session } from "../../../../../fixtures/session.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-gq43",
    surfaces: ["Query.appInstallation", "Mutation.appInstallationCheckReadiness"],
    aspects: ["happy-path", "auth-forbidden", "tenant-isolation"],
    title: "a project reader loads an installation but cannot start a readiness check of the App",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const { owner, id: organization, invite, project } = await membership(request, endpoints);
    const { installationId: id } = await installProvider(request, endpoints, "zaytra-smtp", owner);
    const { domain } = await project();
    const { organizationUpdate } = await graphql(
      request,
      endpoints.gateway,
      CreateAccessRoleDocument,
      {
        id: organization,
        input: {
          domain,
          name: "app-reader",
          displayName: "App reader",
          permissions: ["project.profile", "project.apps"].map((resource) => ({
            resource,
            action: Action.Read,
          })),
        },
      },
      owner.headers,
    );
    expect(organizationUpdate.userErrors).toEqual([]);
    const reader = await memberSession(request, endpoints);
    await invite(reader.user.email, domain, "app-reader");
    const headers = { ...owner.headers, authorization: reader.headers.authorization };
    const projectId = decodeGlobalIdByType(owner.project.id, GlobalIdEntity.Project);
    const target = { action: "apps.checkCapabilityReadiness", projectId };
    const proxy = async (operation: string, data: object) => {
      const response = await request.post(`${endpoints.proxy}/__test/actions/${operation}`, {
        data,
      });
      expect(response.status(), await response.text()).toBe(200);
      return response.json();
    };
    const checks = async () => (await proxy("stats", target)).calls;
    const read = (as: Record<string, string>) =>
      graphql(request, endpoints.gateway, AppInstallationAdministrationDocument, { id }, as);
    const check = async (as: Record<string, string>) =>
      (await graphql(request, endpoints.gateway, AppReadinessCheckDocument, { id }, as))
        .appInstallationCheckReadiness;

    // Count the calls that would reach the App, without changing them.
    await proxy("fault", { ...target, mode: "PASS" });
    try {
      expect((await read(headers)).appInstallation).toMatchObject({ id, status: "ACTIVE" });
      expect(await check(headers)).toEqual({
        readiness: null,
        userErrors: [{ code: "FORBIDDEN" }],
      });
      expect(await checks()).toBe(0);

      expect(await check(owner.headers)).toEqual({
        readiness: { capability: null, status: "NOT_CONFIGURED" },
        userErrors: [],
      });
      expect(await checks()).toBe(1);
    } finally {
      await proxy("restore", target);
    }

    const stranger = await session(request, endpoints);
    expect((await read(stranger.headers)).appInstallation).toBeNull();
  },
);

zaytraTest(
  {
    sc: "SC-crd9",
    surface: "Query.appInstallation",
    aspect: "happy-path",
    title: "readiness follows the accepted manifest when no capability is assigned",
  },
  async ({ request, endpoints }) => {
    const { owner, installationId: id } = await installProvider(request, endpoints, "zaytra-smtp");
    const read = async () =>
      (
        await graphql(
          request,
          endpoints.gateway,
          AppInstallationAdministrationDocument,
          { id },
          owner.headers,
        )
      ).appInstallation!;
    const readiness = [null, "notifications"].map((capability) => ({
      capability,
      status: "NOT_CONFIGURED",
      reasonCode: "SMTP_ACTIVE_CONNECTION_REQUIRED",
    }));
    const assigned = await read();
    expect(assigned.capabilities).not.toEqual([]);
    expect(assigned.readiness).toEqual(readiness);

    // The Apps of the stand get their routes at installation: remove them to have none assigned.
    await query(endpoints.databases.business, "DELETE FROM apps.slots WHERE installation_id = $1", [
      decodeGlobalIdByType(id, GlobalIdEntity.AppInstallation),
    ]);
    expect(await read()).toEqual({ ...assigned, capabilities: [] });
  },
);
