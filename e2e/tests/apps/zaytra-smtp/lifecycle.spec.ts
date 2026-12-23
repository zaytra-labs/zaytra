import { print } from "graphql";
import {
  AppByCodeDocument,
  MigrationInstallDocument,
  MigrationInstallationDocument,
  MigrationSmtpPresetsDocument,
  SmtpCreateDocument,
  SmtpDetailsDocument,
  SmtpDisconnectDocument,
  SmtpEditAndActivateDocument,
} from "../../../codegen/graphql.js";
import { graphql } from "../../../fixtures/graphql.js";
import { session } from "../../../fixtures/session.js";
import { standPort } from "../../../fixtures/stand.js";
import { expect, zaytraTest } from "../../../fixtures/testing.js";
import { finishedWorkflows } from "../../../fixtures/workflows.js";

zaytraTest(
  {
    sc: ["SC-gq44", "SC-gq52"],
    surfaces: [
      "Query.apps",
      "Mutation.appInstallationCreate",
      "Query.appInstallation",
      "Query.smtpProviderPresets",
      "Mutation.smtpConfigurationCreate",
      "Mutation.smtpConfigurationUpdate",
      "Query.smtpConfiguration",
      "Query.smtpConfigurations",
      "Mutation.smtpConfigurationDelete",
    ],
    workflows: ["apps.appInstallationCreate", "apps.zaytra-smtp.install"],
    aspects: ["happy-path", "auth-forbidden"],
    title: "Apps ingress: App subgraph via gateway and closed direct routes",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const catalog = async (code: string) =>
      (await graphql(request, endpoints.gateway, AppByCodeDocument, { code }, owner.headers)).apps;
    const before = await catalog("zaytra-smtp");
    expect(before.totalCount).toBe(1);
    expect(before.edges[0].node).toEqual({ code: "zaytra-smtp", installation: null });
    for (const code of ["zaytra", "ZAYTRA-SMTP", "unknown-" + owner.suffix]) {
      expect(await catalog(code)).toMatchObject({
        totalCount: 0,
        edges: [],
        pageInfo: { startCursor: null, endCursor: null },
      });
    }
    const installed = (
      await graphql(
        request,
        endpoints.gateway,
        MigrationInstallDocument,
        { input: { appCode: "zaytra-smtp" } },
        owner.headers,
      )
    ).appInstallationCreate;
    expect(installed.userErrors).toEqual([]);
    await expect
      .poll(
        async () =>
          (
            await graphql(
              request,
              endpoints.gateway,
              MigrationInstallationDocument,
              { id: installed.appInstallation!.id },
              owner.headers,
            )
          ).appInstallation?.status,
        { timeout: 15000 },
      )
      .toBe("ACTIVE");
    await finishedWorkflows(
      endpoints.databases.zaytra_dbos,
      owner,
      "apps.appInstallationCreate",
      "apps.zaytra-smtp.install",
    );
    const active = await catalog("zaytra-smtp");
    expect(active.edges[0].node).toMatchObject({
      code: "zaytra-smtp",
      installation: { id: installed.appInstallation!.id, status: "ACTIVE" },
    });
    const presets = await graphql(
      request,
      endpoints.gateway,
      MigrationSmtpPresetsDocument,
      {},
      owner.headers,
    );
    expect(presets.smtpProviderPresets).toEqual([
      { provider: "SENDGRID", label: "SendGrid", port: 587, security: "STARTTLS" },
      {
        provider: "MAILCHIMP_TRANSACTIONAL",
        label: "Mailchimp Transactional",
        port: 587,
        security: "STARTTLS",
      },
      { provider: "GOOGLE_WORKSPACE", label: "Google Workspace", port: 587, security: "STARTTLS" },
      { provider: "CUSTOM", label: "Custom SMTP", port: 587, security: "STARTTLS" },
    ]);
    const create = async (name: string) => {
      const { smtpConfigurationCreate } = await graphql(
        request,
        endpoints.gateway,
        SmtpCreateDocument,
        { name },
        owner.headers,
      );
      expect(smtpConfigurationCreate.userErrors).toEqual([]);
      return smtpConfigurationCreate.smtpConfiguration!;
    };
    const initial = await create("Initial");
    expect(initial).toMatchObject({ status: "ACTIVE", hasPassword: false });
    const additional = await create("Another");
    expect(additional.status).toBe("INACTIVE");
    const id = additional.id;
    const { smtpConfigurationUpdate } = await graphql(
      request,
      endpoints.gateway,
      SmtpEditAndActivateDocument,
      { id },
      owner.headers,
    );
    expect(smtpConfigurationUpdate.userErrors).toEqual([]);
    expect(smtpConfigurationUpdate.operationResults).toEqual([
      { type: "FIELDS", applied: true, errors: [] },
      { type: "LIFECYCLE", applied: true, errors: [] },
    ]);
    const details = await graphql(
      request,
      endpoints.gateway,
      SmtpDetailsDocument,
      { id },
      owner.headers,
    );
    expect(details.smtpConfiguration).toEqual({ id, displayName: "Primary", status: "ACTIVE" });
    expect(details.smtpConfigurations.totalCount).toBe(2);
    expect(details.smtpConfigurations.edges.map(({ node }) => node)).toEqual([
      { id: initial.id, status: "INACTIVE" },
      { id, status: "ACTIVE" },
    ]);
    const { smtpConfigurationDelete } = await graphql(
      request,
      endpoints.gateway,
      SmtpDisconnectDocument,
      { id },
      owner.headers,
    );
    expect(smtpConfigurationDelete).toEqual({ deletedSmtpConfigurationId: id, userErrors: [] });
    const apps = `http://127.0.0.1:${standPort(11022)}`;
    const publicHttp = `http://127.0.0.1:${standPort(11096)}`;
    const direct = await request.post(`${apps}/subgraphs/zaytra-smtp/graphql`, {
      headers: owner.headers,
      data: { query: print(MigrationSmtpPresetsDocument) },
    });
    expect(direct.status(), await direct.text()).toBe(401);
    const unknown = await request.post(`${apps}/subgraphs/missing/graphql`, {
      data: { query: print(MigrationSmtpPresetsDocument) },
    });
    expect(unknown.status()).toBe(503);
    expect(await unknown.json()).toEqual({
      code: "APP_SUBGRAPH_NOT_READY",
      appCode: "missing",
      surface: "admin",
    });
    expect((await request.get(`${publicHttp}/healthz`)).status()).toBe(200);
    const publicResponse = await request.get(
      `${publicHttp}/apps/zaytra-smtp/${installed.appInstallation!.id}/invalid/`,
    );
    expect(publicResponse.status()).toBe(404);
  },
);
