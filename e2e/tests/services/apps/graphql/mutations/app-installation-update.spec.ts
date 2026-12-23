import { randomUUID } from "node:crypto";
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import {
  AppInstallationAdministrationDocument,
  AppInstallationChangeDocument,
  AppInstallationSecretOperationAction,
  MigrationInstallDocument,
} from "../../../../../codegen/graphql.js";
import { test } from "../../../../../fixtures/api.js";
import { query, workflowHistory } from "../../../../../fixtures/database.js";
import { installProvider } from "../../../../../fixtures/delivery.js";
import { graphql } from "../../../../../fixtures/graphql.js";
import { session } from "../../../../../fixtures/session.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";
import { finishedWorkflows } from "../../../../../fixtures/workflows.js";

zaytraTest(
  {
    sc: ["SC-aps1", "SC-aps2"],
    surfaces: ["Mutation.appInstallationUpdate", "Mutation.appInstallationCreate"],
    workflow: "apps.appInstallationUpdate",
    aspects: ["happy-path", "validation"],
    title: "only declared platform secrets are written, and no workflow keeps their value",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const { owner, installationId: id } = await installProvider(request, endpoints, "zaytra-smtp");
    const installationId = decodeGlobalIdByType(id, GlobalIdEntity.AppInstallation);
    const read = async () =>
      (
        await graphql(
          request,
          endpoints.gateway,
          AppInstallationAdministrationDocument,
          { id },
          owner.headers,
        )
      ).appInstallation;
    const stored = () =>
      query(
        endpoints.databases.business,
        `SELECT name, version, ciphertext FROM apps.app_installation_secrets
         WHERE installation_id = $1 ORDER BY name`,
        [installationId],
      );
    const history = async (value: string) =>
      Number(
        (
          await query(
            endpoints.databases.zaytra_dbos,
            `SELECT (SELECT count(*) FROM ${workflowHistory} w
                     WHERE strpos(concat(inputs, output, error), $1) > 0)
                  + (SELECT count(*) FROM dbos.operation_outputs
                     WHERE strpos(concat(output, error), $1) > 0) AS found`,
            [value],
          )
        )[0].found,
      );
    const change = async (
      secrets: { name: string; value: string }[],
      configuration?: Record<string, unknown>,
    ) =>
      (
        await graphql(
          request,
          endpoints.gateway,
          AppInstallationChangeDocument,
          {
            id,
            operations: {
              ...(configuration ? { configuration: { configuration } } : {}),
              secrets: secrets.map((secret) => ({
                action: AppInstallationSecretOperationAction.Set,
                ...secret,
              })),
            },
          },
          owner.headers,
        )
      ).appInstallationUpdate;

    const value = `platform-secret-${randomUUID()}`;
    const set = await change([{ name: "smtpPassword", value }]);
    expect(set.userErrors).toEqual([]);
    expect(set.operationResults).toEqual([{ applied: true, errors: [] }]);
    const before = await read();
    expect(before).toMatchObject({ configuredSecretNames: ["smtpPassword"] });
    await finishedWorkflows(endpoints.databases.zaytra_dbos, owner, "apps.appInstallationUpdate");
    const [first] = await stored();
    expect(first).toMatchObject({ name: "smtpPassword", version: expect.anything() });
    expect(first.ciphertext).not.toContain(value);

    // A key generation belongs to the App: the whole request is refused before anything is stored.
    const foreign = `app-key-${randomUUID()}`;
    const refused = await change(
      [
        { name: "smtpPassword", value: foreign },
        { name: "credential-key.v1", value: foreign },
      ],
      { changed: true },
    );
    expect(refused).toMatchObject({
      appInstallation: null,
      operationResults: [],
      userErrors: [{ field: ["operations", "secrets", "1", "name"] }],
    });
    expect(await read()).toEqual(before);
    expect(await stored()).toEqual([first]);
    expect(await history(foreign)).toBe(0);
    const other = await session(request, endpoints);
    const { appInstallationCreate } = await graphql(
      request,
      endpoints.gateway,
      MigrationInstallDocument,
      {
        input: {
          appCode: "zaytra-smtp",
          secrets: [{ name: "credential-key.v1", value: foreign }],
        },
      },
      other.headers,
    );
    expect(appInstallationCreate).toMatchObject({
      appInstallation: null,
      userErrors: [{ field: ["input", "secrets"] }],
    });

    // A new value replaces the old one; the durable input has a handle and a fingerprint of it.
    const next = `platform-secret-${randomUUID()}`;
    expect((await change([{ name: "smtpPassword", value: next }])).operationResults).toEqual([
      { applied: true, errors: [] },
    ]);
    const [second] = await stored();
    expect(second.version).not.toEqual(first.version);
    expect(second.ciphertext).not.toEqual(first.ciphertext);
    for (const secret of [value, next]) {
      expect(await history(secret)).toBe(0);
    }
    const handles = await query(
      endpoints.databases.business,
      `SELECT id, ciphertext FROM apps.app_secret_ingress
       WHERE installation_id = $1 AND consumed_at IS NOT NULL`,
      [installationId],
    );
    expect(handles).toHaveLength(2);
    for (const handle of handles) {
      expect(handle.ciphertext).toBe("");
      const [input] = await query(
        endpoints.databases.zaytra_dbos,
        `SELECT inputs FROM ${workflowHistory} w
         WHERE attributes->>'zaytraOperation' = 'apps.appInstallationUpdate'
           AND strpos(inputs, $1) > 0`,
        [handle.id],
      );
      expect(input?.inputs).toContain("fingerprint");
    }
  },
);
