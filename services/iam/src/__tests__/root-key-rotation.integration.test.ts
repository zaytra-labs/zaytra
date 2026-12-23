import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { ApplicationAuthLiveStateInvalidationBus } from "../events/application-auth/index.js";
import { iamTransactions } from "../infrastructure/db/database.js";
import { rotateRootKeys } from "../operator.js";
import { ApplicationAuthConfigurationRepository } from "../repositories/ApplicationAuthConfigurationRepository.js";
import {
  ApplicationAuthKeyring,
  EnvironmentApplicationAuthRootKeyProvider,
} from "../services/ApplicationAuthKeyring.js";
import { realmDatabase, type RealmDatabase } from "./support/realmDatabase.js";
import { oauth, random, realmHttp, type AuthServer } from "./support/realmHttp.js";

const url = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
jest.setTimeout(30000);

integration("root key rotation through the operator entry point", () => {
  let fixture: RealmDatabase;
  let server: AuthServer;
  const keys = new Map([1, 2].map((version) => [version, randomBytes(32)]));
  const keyring = (activeVersion: number, versions = [...keys.keys()]) =>
    new ApplicationAuthKeyring(
      new EnvironmentApplicationAuthRootKeyProvider({
        activeVersion,
        keys: new Map(versions.map((version) => [version, keys.get(version)!])),
      }),
    );
  const configurations = (ring: ApplicationAuthKeyring) =>
    new ApplicationAuthConfigurationRepository(
      fixture.db,
      iamTransactions(fixture.db),
      ring,
      new ApplicationAuthLiveStateInvalidationBus(),
    );
  beforeAll(async () => {
    fixture = await realmDatabase(url!);
    server = await realmHttp(fixture, { keyring: keyring(1) });
  });
  afterAll(async () => {
    await server?.close();
    await fixture?.close();
  });

  it("SC-rs7e moves every realm and stored secret and can be repeated", async () => {
    const rotate = (endApplicationSessions: boolean) =>
      rotateRootKeys(
        fixture.pool.options.connectionString!,
        { from: 1, to: 2, endApplicationSessions },
        {
          IAM_APPLICATION_AUTH_ROOT_KEYS: JSON.stringify(
            Object.fromEntries(
              [...keys].map(([version, key]) => [version, key.toString("base64")]),
            ),
          ),
          IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION: "2",
        },
      );
    const sessions = async () =>
      (
        await fixture.pool.query<{ kind: string; count: number }>(
          `SELECT r.kind, count(s.id)::int AS count FROM iam.auth_realm r
           LEFT JOIN iam.auth_session s ON s.realm_id=r.id GROUP BY r.kind ORDER BY r.kind`,
        )
      ).rows;
    const application = await server.provision();
    await oauth(server.app, server.platform).signIn("platform@example.test", random(), true);
    await oauth(server.app, application).signIn("customer@example.test", random(), true);
    const before = await sessions();
    expect(before.map(({ kind, count }) => [kind, count > 0])).toEqual([
      ["application", true],
      ["platform", true],
    ]);
    expect(await configurations(keyring(1)).listUsedKeyVersions()).toEqual([1]);

    await expect(rotate(false)).resolves.toEqual({
      status: "applications-pending",
      applications: 1,
    });
    expect(await configurations(keyring(1)).listUsedKeyVersions()).toEqual([1]);
    expect(await sessions()).toEqual(before);

    // Another transaction holds one signing key, so the first run cannot finish.
    const lock = await fixture.pool.connect();
    try {
      await lock.query("BEGIN");
      const held = await lock.query(
        `SELECT id FROM iam.auth_jwks WHERE realm_id=(SELECT id FROM iam.auth_realm WHERE kind='platform')
         LIMIT 1 FOR UPDATE`,
      );
      expect(held.rowCount).toBe(1);
      await expect(rotate(true)).resolves.toEqual({ status: "locked", remaining: 1 });
    } finally {
      await lock.query("ROLLBACK");
      lock.release();
    }
    await expect(rotate(true)).resolves.toEqual({
      status: "rotated",
      applications: 0,
      records: 1,
      versionsInUse: [2],
    });
    await expect(rotate(true)).resolves.toMatchObject({ status: "rotated", records: 0 });

    // Only the application users sign in again. The retired key is no longer needed.
    expect(await sessions()).toEqual([
      { kind: "application", count: 0 },
      before.find(({ kind }) => kind === "platform"),
    ]);
    await configurations(keyring(2, [2])).assertKeyringReady();
  });
});
