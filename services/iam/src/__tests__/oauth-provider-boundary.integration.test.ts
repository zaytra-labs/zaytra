import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { OAuthClientSecretCodec } from "../services/OAuthClientSecretCodec.js";
import { InMemoryApplicationAuthRateLimitAdapter } from "../services/ApplicationAuthRateLimiter.js";
import {
  ApplicationOAuthClientAuthenticator,
  parseBasicClientCredentials,
} from "../services/ApplicationOAuthClientAuthenticator.js";
import { clientSecretStorage } from "../auth/oauthStorage.js";
import { platformSettings, realmDatabase, type RealmDatabase } from "./support/realmDatabase.js";
import { testKeyring } from "./support/realmFactory.js";
import { oauth, random, realmHttp, type AuthServer, type Client } from "./support/realmHttp.js";

const url = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
jest.setTimeout(30000);

integration("OAuth provider integration through two IAM replicas", () => {
  let fixture: RealmDatabase;
  let writer: AuthServer;
  let reader: AuthServer;
  beforeAll(async () => {
    fixture = await realmDatabase(url!);
    const common = {
      keyring: testKeyring(),
      settings: platformSettings(),
      limits: new InMemoryApplicationAuthRateLimitAdapter(),
    };
    writer = await realmHttp(fixture, common);
    reader = await realmHttp(fixture, { ...common, replica: true });
  });
  afterAll(async () => {
    await Promise.all([writer?.close(), reader?.close()]);
    await fixture?.close();
  });

  async function provider(client: Client) {
    const applicationId = client.base.split("/").at(-1)!;
    const runtime = await writer.kernel.authRealms.resolveProtocol({
      kind: "application",
      applicationId,
    });
    const { adapter, options } = await runtime.auth.$context;
    const plugin = options.plugins!.find((item) => item.id === "oauth-provider") as unknown as {
      options: {
        storeClientSecret: ReturnType<typeof clientSecretStorage>;
        generateRefreshToken?: () => string;
      };
    };
    return { applicationId, runtime, adapter, options: plugin.options };
  }

  it.each(["expire", "revokePrevious"] as const)(
    "SC-k4hl SC-k4i3 authenticates one revision across token, headless and management during overlap then %s",
    async (finish) => {
      const client = await writer.provision();
      const { applicationId, runtime, adapter } = await provider(client);
      const old = parseBasicClientCredentials(client.authorization)!.clientSecret;
      const store = clientSecretStorage(fixture.db, runtime.realm);
      const codec = new OAuthClientSecretCodec();
      const where = [{ field: "clientId", value: client.clientId }];
      const read = (select?: string[]) =>
        adapter.findOne<Record<string, string>>({
          model: "oauthClient",
          where,
          select,
        });
      const stale = (await read())!.clientSecret;
      const rotate = (value: string, overlap: boolean) =>
        writer.clients.rotateManagedSecret({
          clientId: client.clientId,
          applicationId,
          actorId: "fixture",
          previousSecretValidForMs: overlap ? 86_400_000 : null,
          clientSecretHash: codec.hash(value),
        });
      const current = random();
      await rotate(current, true);
      const full = (await read())!;
      const partial = (await read(["clientSecret"]))!;
      expect(Object.keys(partial)).toEqual(["clientSecret"]);
      expect(partial.clientSecret === full.clientSecret).toBe(true);
      expect(Object.keys(full)).not.toContain("previousClientSecret");
      expect(Object.keys(full)).not.toContain("previousClientSecretExpiresAt");
      expect((await read(["clientId"]))?.clientSecret).toBeUndefined();
      expect([old, current].some((value) => full.clientSecret.includes(value))).toBe(false);
      expect(await store.verify(old, stale)).toBe(false);
      // Even a current digest alone cannot authenticate an unbound token operation.
      expect(full.clientSecret === codec.hash(current)).toBe(true);
      expect(await store.verify(old, full.clientSecret)).toBe(false);
      expect(await store.verify(current, partial.clientSecret)).toBe(false);
      const other = await provider(await writer.provision());
      expect(
        await clientSecretStorage(fixture.db, other.runtime.realm).verify(old, full.clientSecret),
      ).toBe(false);
      await expect(
        adapter.update({ model: "oauthClient", where, update: partial }),
      ).rejects.toThrow();
      await expect(
        adapter.create({ model: "oauthClient", data: { ...partial, clientId: random() } }),
      ).rejects.toThrow();
      const {
        rows: [window],
      } = await fixture.pool.query(
        `SELECT extract(epoch FROM previous_client_secret_expires_at - clock_timestamp()) AS seconds
         FROM iam.oauth_client WHERE client_id=$1`,
        [client.clientId],
      );
      expect(Number(window.seconds)).toBeGreaterThan(86_390);
      expect(Number(window.seconds)).toBeLessThanOrEqual(86_400);
      const api = oauth(writer.app, client);
      const second = oauth(reader.app, client);
      const { options } = await provider(client);
      const verify = jest.spyOn(options.storeClientSecret, "verify");
      let token: string;
      try {
        const first = await api.signIn("overlap@example.test", random(), true);
        expect(verify).toHaveBeenCalled();
        token = first.refresh_token;
      } finally {
        verify.mockRestore();
      }
      expect((await second.protocol("introspect", { token })).json().active).toBe(true);
      expect((await second.protocol("revoke", { token: random() })).statusCode).toBe(200);
      const latest = finish === "expire" ? current : random();
      if (finish === "expire") {
        await fixture.pool.query(
          "UPDATE iam.oauth_client SET previous_client_secret_expires_at=clock_timestamp() WHERE client_id=$1",
          [client.clientId],
        );
      } else {
        await rotate(latest, false);
      }
      expect((await read(["clientSecret"]))!.clientSecret === codec.hash(latest)).toBe(true);
      const rejected = [
        await second.refresh(token),
        await api.protocol("introspect", { token }),
        await second.protocol("revoke", { token }),
        await api.headless("/transactions", api.startFields().fields),
      ];
      for (const response of rejected) {
        expect(response.statusCode).toBe(401);
      }
      const authorized = oauth(reader.app, {
        ...client,
        authorization: "Basic " + Buffer.from(client.clientId + ":" + latest).toString("base64"),
      });
      expect((await authorized.refresh(token)).statusCode).toBe(200);
    },
  );

  it("rejects a stale authentication even when rotation keeps that digest in overlap", async () => {
    const client = await writer.provision();
    const api = oauth(writer.app, client);
    const issued = await api.signIn("revision@example.test", random(), true);
    const { runtime, applicationId } = await provider(client);
    const before = await new ApplicationOAuthClientAuthenticator(
      writer.clients,
    ).authenticateConfidential(runtime.realm, client.authorization);
    await writer.clients.rotateManagedSecret({
      applicationId,
      clientId: client.clientId,
      actorId: "fixture",
      previousSecretValidForMs: 86_400_000,
      clientSecretHash: new OAuthClientSecretCodec().hash(random()),
    });
    const form = new URLSearchParams({
      grant_type: "refresh_token",
      resource: runtime.resource,
      refresh_token: issued.refresh_token,
    });
    for (const token of [issued.refresh_token, random()]) {
      form.set("refresh_token", token);
      const response = await runtime.auth.exchange(
        new Request(runtime.issuer + "/oauth2/token", {
          method: "POST",
          headers: { authorization: client.authorization },
          body: form,
        }),
        before!,
        form,
      );
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "invalid_client" });
    }
    expect((await api.refresh(issued.refresh_token)).statusCode).toBe(200);
  });

  it("checks duplicate scope and expired overlap before reading either refresh", async () => {
    const client = await writer.provision();
    const api = oauth(writer.app, client);
    const original = await api.signIn("overlap-deadline@example.test", random(), true);
    const { runtime, applicationId } = await provider(client);
    await writer.clients.rotateManagedSecret({
      applicationId,
      clientId: client.clientId,
      actorId: "fixture",
      previousSecretValidForMs: 86_400_000,
      clientSecretHash: new OAuthClientSecretCodec().hash(random()),
    });
    const previous = await new ApplicationOAuthClientAuthenticator(
      writer.clients,
    ).authenticateConfidential(runtime.realm, client.authorization);
    expect(previous?.secretMatch).toBe("previous");
    const exchange = (form: URLSearchParams) =>
      runtime.auth.exchange(
        new Request(runtime.issuer + "/oauth2/token", {
          method: "POST",
          headers: { authorization: client.authorization },
          body: form,
        }),
        previous!,
        form,
      );
    const form = new URLSearchParams({
      grant_type: "refresh_token",
      resource: runtime.resource,
      refresh_token: original.refresh_token,
    });
    form.append("scope", "openid");
    form.append("scope", "email");
    const duplicate = await exchange(form);
    expect(duplicate.status).toBe(400);
    expect(await duplicate.json()).toEqual({ error: "invalid_request" });
    form.set("scope", "openid openid");
    const repeated = await exchange(form);
    expect(repeated.status).toBe(400);
    expect(await repeated.json()).toEqual({ error: "invalid_scope" });
    form.delete("scope");
    await fixture.pool.query(
      "UPDATE iam.oauth_client SET previous_client_secret_expires_at=clock_timestamp() WHERE client_id=$1",
      [client.clientId],
    );
    for (const token of [original.refresh_token, random()]) {
      form.set("refresh_token", token);
      const rejected = await exchange(form);
      expect(rejected.status).toBe(401);
      expect(await rejected.json()).toEqual({ error: "invalid_client" });
    }
  });

  it("returns 503 instead of an inactive decision when refresh lookup is unavailable", async () => {
    const client = await writer.provision();
    const api = oauth(writer.app, client);
    const issued = await api.signIn("lookup@example.test", random(), true);
    const lookup = jest
      .spyOn(writer.kernel.repository.applicationTokenValidation, "findRefreshTokenByHash")
      .mockRejectedValue(new Error("Unavailable storage"));
    try {
      for (const token of [issued.refresh_token, issued.access_token]) {
        for (const operation of ["introspect", "revoke"]) {
          const response = await api.protocol(operation, { token });
          expect(response.statusCode).toBe(503);
          expect(response.json().error).toBe("temporarily_unavailable");
          expect(response.json()).not.toHaveProperty("active");
        }
      }
    } finally {
      lookup.mockRestore();
    }
    expect((await oauth(reader.app, client).refresh(issued.refresh_token)).statusCode).toBe(200);
  });

  it("SC-8qsf uses the stored key for a dotted refresh even with a misleading token type hint", async () => {
    const client = await writer.provision();
    const { options } = await provider(client);
    const api = oauth(writer.app, client);
    const remote = oauth(reader.app, client);
    options.generateRefreshToken = () => random() + "." + random();
    try {
      const first = await api.signIn("dotted@example.test", random(), true);
      expect(first.refresh_token.includes(".")).toBe(true);
      const form = { token: first.refresh_token, token_type_hint: "access_token" };
      expect((await remote.protocol("introspect", form)).json().active).toBe(true);
      expect(
        (
          await remote.protocol("introspect", {
            token: first.access_token,
            token_type_hint: "refresh_token",
          })
        ).json().active,
      ).toBe(true);
      expect(
        (
          await api.protocol("revoke", {
            token: first.access_token,
            token_type_hint: "refresh_token",
          })
        ).json().error,
      ).toBe("unsupported_token_type");
      const next = await remote.refresh(first.refresh_token);
      expect(next.statusCode).toBe(200);
      expect((await api.protocol("revoke", form)).statusCode).toBe(200);
      for (const token of [next.json().refresh_token, next.json().access_token]) {
        expect((await remote.protocol("introspect", { token })).json()).toEqual({ active: false });
      }
    } finally {
      delete options.generateRefreshToken;
    }
  });
});
