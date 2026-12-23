import { claimed } from "./support/deletion.js";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { assertExchangeOpen, runProvider } from "../auth/exchangeContext.js";
import { remainingLifetime } from "../auth/tokenResponse.js";
import { InvalidGrant } from "../auth/grantBinding.js";
import { tokenKey } from "../auth/tokenKey.js";
import { InMemoryApplicationAuthRateLimitAdapter } from "../services/ApplicationAuthRateLimiter.js";
import { jwks } from "../repositories/models/index.js";
import { AuthAccountRepository } from "../repositories/AuthAccountRepository.js";
import { sql } from "drizzle-orm";
import { iamTransactions } from "../infrastructure/db/database.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { setTimeout as delay } from "node:timers/promises";
import { Cache, MemoryCacheStore, iamTags, setCacheInstance } from "@zaytra/cache";
import { createHash } from "node:crypto";
import { decodeJwt } from "jose";
import { platformSettings, realmDatabase, type RealmDatabase } from "./support/realmDatabase.js";
import { testKeyring } from "./support/realmFactory.js";
import { oauth, random, realmHttp, type AuthServer, type Tokens } from "./support/realmHttp.js";

const url = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
jest.setTimeout(30000);

function binding(tokens: Tokens) {
  const claims = decodeJwt(tokens.access_token);
  return {
    grant: String(claims.token_family_id),
    user: String(claims.sub),
    sid: String(claims.sid),
  };
}

// Queue real requests behind the row both writers need. Do not release that
// lock until PostgreSQL confirms the requested order of the waiting writers.
async function ordered<T, U>(
  fixture: RealmDatabase,
  user: string,
  first: () => Promise<T>,
  second: () => Promise<U>,
  grantId?: string,
) {
  const lock = await fixture.pool.connect();
  const waitFor = async (count: number) => {
    const until = Date.now() + 5000;
    while (Date.now() < until) {
      await lock.query("SELECT pg_stat_clear_snapshot()");
      const { rows } = await lock.query(
        `SELECT count(*)::int AS waiting FROM pg_stat_activity
         WHERE datname=current_database() AND pid<>pg_backend_pid()
           AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0
           AND application_name IN ('iam_test_first','iam_test_second')`,
      );
      if (rows[0].waiting === count) {
        return;
      }
      await delay(10);
    }
    throw new Error("Missing blocked IAM transaction " + count);
  };
  let a: Promise<T>, b: Promise<U>;
  try {
    await lock.query("BEGIN");
    if (grantId) {
      // Concurrent exchanges share the owner and session. The grant orders their writes.
      await lock.query("SELECT id FROM iam.oauth_grant WHERE id=$1 AND user_id=$2 FOR UPDATE", [
        grantId,
        user,
      ]);
    } else {
      await lock.query("SELECT id FROM iam.auth_user WHERE id=$1 FOR UPDATE", [user]);
    }
    a = first();
    await waitFor(1);
    b = second();
    await waitFor(2);
  } finally {
    await lock.query("ROLLBACK");
    lock.release();
  }
  return Promise.all([a, b] as const);
}

for (const mode of ["off", "on"] as const) {
  integration("Immediate grant revocation with cache " + mode, () => {
    let fixture: RealmDatabase;
    let writer: AuthServer;
    let reader: AuthServer;
    let store: MemoryCacheStore;
    let cache: Cache;
    const password = random();
    // Every case gets a new quota window. Both live servers share it.
    let quotaTime = Date.now();
    beforeEach(() => {
      quotaTime += 3_600_000;
    });
    beforeAll(async () => {
      fixture = await realmDatabase(url!);
      store = new MemoryCacheStore();
      cache = new Cache(store, { mode, namespace: "test-" + mode });
      setCacheInstance(cache);
      const common = {
        keyring: testKeyring(),
        settings: platformSettings(),
        limits: new InMemoryApplicationAuthRateLimitAdapter(() => quotaTime),
      };
      writer = await realmHttp(fixture, common);
      reader = await realmHttp(fixture, { ...common, replica: true });
    });
    afterAll(async () => {
      await Promise.all([writer?.close(), reader?.close()]);
      cache?.close();
      await fixture?.close();
    });
    const issue = (name: string) =>
      oauth(writer.app, writer.platform).signIn(name + "@example.test", password, true);
    const info = (token: string) =>
      reader.app.send({
        method: "GET",
        url: reader.platform.base + "/oauth2/userinfo",
        headers: { authorization: "Bearer " + token },
      });
    const history = async (id: string) =>
      (
        await fixture.pool.query(
          `SELECT t.end_reason, t.revoked IS NOT NULL AS ended, g.revoked_at IS NOT NULL AS closed
        FROM iam.oauth_grant g JOIN iam.oauth_refresh_token t ON t.grant_id=g.id
        WHERE g.id=$1 ORDER BY t.predecessor_id NULLS FIRST`,
          [id],
        )
      ).rows;

    async function authorizations(name: string) {
      const device = await oauth(writer.app, writer.platform).signIn(
        name + "@example.test",
        password,
        true,
        "openid email",
      );
      const api = oauth(writer.app, writer.platform);
      const full = await api.signIn(name + "@example.test", password);
      const sibling = await api.signIn(name + "@example.test", password, false, "openid email");
      expect(binding(sibling).sid).not.toBe(binding(full).sid);
      expect(sibling.refresh_token).toBeUndefined();
      expect(binding(device).sid).not.toBe(binding(full).sid);
      return { device, full, sibling, api };
    }

    async function narrow(original: Tokens, scope = "openid email") {
      const response = await oauth(writer.app, writer.platform).protocol("token", {
        grant_type: "refresh_token",
        resource: writer.platform.resource,
        refresh_token: original.refresh_token,
        scope,
      });
      expect(response.statusCode).toBe(200);
      const narrowed = response.json<Tokens>();
      expect(narrowed.scope).toBe(scope);
      expect(narrowed.refresh_token).toEqual(expect.any(String));
      expect(binding(narrowed)).toEqual(binding(original));
      return narrowed;
    }

    it.each(["R1", "R2", "concurrent replay"] as const)(
      "SC-lv54 SC-lv55 consumes the last refresh exactly once and isolates %s",
      async (action) => {
        const { full, device, sibling, api } = await authorizations(
          "terminal-" + action.split(" ")[0].toLowerCase(),
        );
        const { grant, user } = binding(full);
        const remote = oauth(reader.app, reader.platform);
        const narrowed = await narrow(full);
        const last = () => api.refresh(narrowed.refresh_token);
        const again = () => remote.refresh(narrowed.refresh_token);
        const [success, replay] =
          action === "concurrent replay"
            ? await ordered(fixture, user, last, again, grant)
            : ([await last(), undefined] as const);
        expect(success.statusCode).toBe(200);
        const final = success.json<Tokens>();
        expect(binding(final)).toEqual(binding(full));
        expect(final.scope).toBe("openid email");
        expect(final).not.toHaveProperty("refresh_token");
        expect(final).not.toHaveProperty("refresh_token_expires_in");
        expect((await history(grant)).map((row) => row.end_reason)).toEqual([
          "rotated",
          "consumed",
        ]);
        if (replay) {
          expect(replay.statusCode).toBe(400);
          expect(replay.json().error).toBe("invalid_grant");
        } else {
          expect((await reader.resolve(final.access_token)).statusCode).toBe(200);
          const token = (action === "R1" ? full : narrowed).refresh_token;
          for (let count = 0; count < 2; count++) {
            expect((await remote.protocol("revoke", { token })).statusCode).toBe(200);
          }
        }
        for (const issued of [full, narrowed, final]) {
          expect((await reader.resolve(issued.access_token)).statusCode).toBe(401);
        }
        expect((await reader.resolve(sibling.access_token)).statusCode).toBe(200);
        expect((await reader.resolve(device.access_token)).statusCode).toBe(200);
        expect((await history(grant)).map((row) => row.end_reason)).toEqual([
          "rotated",
          "consumed",
        ]);
      },
    );

    it("SC-lv54 retains narrowed scope and the original code key throughout rotation", async () => {
      const api = oauth(writer.app, writer.platform);
      const { id, verifier } = await api.start("openid email profile offline_access");
      const login = await api.step(id, "password/sign-up", {
        email: "inheritance@example.test",
        password,
        firstName: "Test",
      });
      const { code } = login.json();
      const original = await api.tokens(code, verifier);
      const narrowed = await narrow(original, "openid email offline_access");
      const next = await api.refresh(narrowed.refresh_token);
      expect(next.statusCode).toBe(200);
      expect(next.json().scope).toBe(narrowed.scope);
      const expansion = await api.protocol("token", {
        grant_type: "refresh_token",
        resource: writer.platform.resource,
        refresh_token: next.json().refresh_token,
        scope: "openid profile offline_access",
      });
      expect(expansion.json().error).toBe("invalid_scope");
      const { rows } = await fixture.pool.query(
        `SELECT scopes,authorization_code_id,token_hash FROM iam.oauth_refresh_token
        WHERE grant_id=$1`,
        [binding(original).grant],
      );
      expect(rows).toHaveLength(3);
      for (const item of [original, narrowed, next.json<Tokens>()]) {
        const row = rows.find(
          (r) => r.token_hash === tokenKey(item.refresh_token, "refresh_token"),
        );
        expect(row.scopes).toEqual(item.scope.split(" "));
        expect(row.authorization_code_id === tokenKey(code, "authorization_code")).toBe(true);
      }
    });

    it.each(["live", "rotated", "consumed"] as const)(
      "SC-lv56 distinguishes an expired %s refresh from an expired grant",
      async (stage) => {
        const original = await issue("expired-" + stage);
        const { grant } = binding(original);
        const api = oauth(reader.app, reader.platform);
        const source = stage === "consumed" ? await narrow(original) : original;
        const next = stage === "live" ? null : await api.refresh(source.refresh_token);
        if (next) {
          expect(next.statusCode).toBe(200);
        }
        const {
          rows: [prior],
        } = await fixture.pool.query(
          `UPDATE iam.oauth_refresh_token SET expires_at=clock_timestamp()
           WHERE grant_id=$1 AND token_hash=$2 RETURNING id,revoked::text AS ended,end_reason`,
          [grant, tokenKey(source.refresh_token, "refresh_token")],
        );
        expect((await api.refresh(source.refresh_token)).json().error).toBe("invalid_grant");
        expect((await reader.resolve(original.access_token)).statusCode).toBe(
          stage === "live" ? 200 : 401,
        );
        if (next) {
          expect((await reader.resolve(next.json().access_token)).statusCode).toBe(401);
          if (stage === "rotated") {
            expect((await api.refresh(next.json().refresh_token)).json().error).toBe(
              "invalid_grant",
            );
          }
        }
        expect(
          (
            await fixture.pool.query(
              "SELECT id,revoked::text AS ended,end_reason FROM iam.oauth_refresh_token WHERE id=$1",
              [prior.id],
            )
          ).rows,
        ).toEqual([prior]);
      },
    );

    it.each(["closed", "expired"] as const)(
      "SC-lv56 rejects a redeemed code for a %s grant without invoking the provider or journaling",
      async (state) => {
        const api = oauth(writer.app, writer.platform);
        const { id, verifier } = await api.start("openid");
        const signedIn = await api.step(id, "password/sign-up", {
          email: "code-" + state + "@example.test",
          password,
          firstName: "Test",
        });
        const { code } = signedIn.json();
        const original = await api.tokens(code, verifier);
        const { grant } = binding(original);
        await fixture.pool.query(
          `UPDATE iam.oauth_grant SET ${state === "closed" ? "revoked_at" : "expires_at"}=clock_timestamp() WHERE id=$1`,
          [grant],
        );
        const recorded = async () =>
          (
            await fixture.pool.query(
              "SELECT count(*) AS changes FROM cache.tag_changes WHERE $1=ANY(tags)",
              [iamTags.grant(grant)],
            )
          ).rows;
        const before = await recorded();
        const runtime = await writer.kernel.authRealms.resolveProtocol({ kind: "platform" });
        const handler = jest.spyOn(runtime.auth, "handler");
        try {
          expect((await api.exchange(code, verifier)).json().error).toBe("invalid_grant");
          expect(handler).not.toHaveBeenCalled();
          expect(await recorded()).toEqual(before);
        } finally {
          handler.mockRestore();
        }
      },
    );

    it("SC-lv41 SC-lv43 accepts only platform access and reports complete dependencies without caching", async () => {
      const grant = await issue("context");
      const { user, sid, grant: id } = binding(grant);
      const first = await reader.resolve(grant.access_token);
      expect(first.statusCode).toBe(200);
      expect(first.headers["cache-control"]).toBe("no-store");
      expect(first.json().result).toMatchObject({
        user: { id: user },
        sessionId: sid,
        grant: { id, expirySource: "token" },
        organizationId: null,
        project: null,
        permissions: [],
      });
      const envelope = first.json().cache;
      expect(envelope.complete).toBe(false);
      expect(envelope.u).toBeLessThanOrEqual(Number(decodeJwt(grant.access_token).exp) * 1000);
      if (mode === "on") {
        expect(envelope.d.map(([key]: string[]) => key)).toEqual(
          expect.arrayContaining([
            iamTags.user(user),
            iamTags.session(sid),
            iamTags.realm(writer.realmId),
            iamTags.client(writer.platform.clientId),
            iamTags.grant(id),
          ]),
        );
      }
      const app = await writer.provision();
      const foreign = await oauth(writer.app, app).signIn("context@example.test", password, true);
      for (const token of [grant.id_token, grant.refresh_token, random(), foreign.access_token]) {
        const rejected = await reader.resolve(token);
        expect(rejected.statusCode).toBe(401);
        expect(rejected.json()).toEqual({ code: "TOKEN_INVALID" });
      }
      const missing = await reader.resolve(grant.access_token, { projectName: "project-missing" });
      expect(missing.statusCode).toBe(403);
      expect(missing.json().code).toBe("ADMIN_CONTEXT_SCOPE_INVALID");
      expect((await reader.resolve(grant.access_token)).statusCode).toBe(200);

      const api = oauth(writer.app, writer.platform);
      const next = await api.refresh(grant.refresh_token);
      expect(next.statusCode).toBe(200);
      const successor = next.json<Tokens>();
      const close = () => api.protocol("revoke", { token: grant.refresh_token });
      expect((await close()).statusCode).toBe(200);
      expect((await close()).statusCode).toBe(200);
      store.bump([iamTags.grant(id)]);
      for (const token of [grant.access_token, successor.access_token]) {
        const denied = await reader.resolve(token);
        expect(denied.statusCode).toBe(401);
        expect(denied.json()).toEqual({ code: "GRANT_REVOKED" });
        expect((await info(token)).statusCode).toBe(401);
      }
      const remote = oauth(reader.app, reader.platform);
      expect(
        (await remote.headless("/account/sessions", undefined, successor.access_token)).statusCode,
      ).toBe(401);
      for (const token of [successor.refresh_token, successor.access_token]) {
        expect((await remote.protocol("introspect", { token })).json()).toEqual({ active: false });
      }
      expect((await remote.refresh(successor.refresh_token)).json().error).toBe("invalid_grant");
      expect((await history(id)).map((row) => row.end_reason)).toEqual(["rotated", "revoked"]);
    });

    it.each(["refresh", "revoke"] as const)(
      "SC-lv47 serializes %s first and ends every successor",
      async (first) => {
        const grant = await issue(first + "-first");
        const { grant: id, user } = binding(grant);
        const refresh = () => oauth(reader.app, reader.platform).refresh(grant.refresh_token);
        const revoke = () =>
          oauth(writer.app, writer.platform).protocol("revoke", { token: grant.refresh_token });
        expect((await reader.resolve(grant.access_token)).statusCode).toBe(200);
        const replies =
          first === "refresh"
            ? await ordered(fixture, user, refresh, revoke)
            : await ordered(fixture, user, revoke, refresh);
        const [rotated, ended] = first === "refresh" ? replies : [replies[1], replies[0]];
        expect(ended.statusCode).toBe(200);
        expect(rotated.statusCode).toBe(first === "refresh" ? 200 : 400);
        expect((await reader.resolve(grant.access_token)).statusCode).toBe(401);
        expect((await refresh()).json().error).toBe("invalid_grant");
        if (first === "refresh") {
          const successor = rotated.json<Tokens>();
          expect((await reader.resolve(successor.access_token)).statusCode).toBe(401);
          expect(
            (await oauth(reader.app, reader.platform).refresh(successor.refresh_token)).json()
              .error,
          ).toBe("invalid_grant");
        }
        const rows = await history(id);
        expect(rows).toHaveLength(first === "refresh" ? 2 : 1);
        expect(rows.every((row) => row.ended && row.closed)).toBe(true);
      },
    );

    it.each([
      ["rotate", true],
      ["rotate", false],
      ["revoke", true],
      ["revoke", false],
    ] as const)(
      "SC-lv45 races predecessor replay with %s, replay first = %s",
      async (action, replayFirst) => {
        const { full, sibling, api } = await authorizations(
          "predecessor-" + action + "-" + replayFirst,
        );
        const { grant, user } = binding(full);
        const remote = oauth(reader.app, reader.platform);
        const current = (await api.refresh(full.refresh_token)).json<Tokens>();
        const replay = () => api.refresh(full.refresh_token);
        const command = () =>
          action === "rotate"
            ? remote.refresh(current.refresh_token)
            : remote.protocol("revoke", { token: current.refresh_token });
        const results = replayFirst
          ? await ordered(fixture, user, replay, command, action === "rotate" ? grant : undefined)
          : await ordered(fixture, user, command, replay, action === "rotate" ? grant : undefined);
        const [denied, result] = replayFirst ? results : [results[1], results[0]];
        expect(denied.json().error).toBe("invalid_grant");
        expect(result.statusCode).toBe(action === "rotate" && replayFirst ? 400 : 200);
        const family = [full, current];
        if (action === "rotate" && !replayFirst) {
          family.push(result.json<Tokens>());
        }
        for (const token of family) {
          expect((await reader.resolve(token.access_token)).statusCode).toBe(401);
          expect((await remote.refresh(token.refresh_token)).json().error).toBe("invalid_grant");
        }
        const rows = await history(grant);
        expect(rows).toHaveLength(family.length);
        expect(rows.every((entry) => entry.ended && entry.closed)).toBe(true);
        expect((await reader.resolve(sibling.access_token)).statusCode).toBe(200);
      },
    );

    it("SC-lv45 serializes refresh replay across pools and commits the protective rejection", async () => {
      const original = await issue("strict-replay");
      const { user, grant } = binding(original);
      const [one, two] = await ordered(
        fixture,
        user,
        () => oauth(writer.app, writer.platform).refresh(original.refresh_token),
        () => oauth(reader.app, reader.platform).refresh(original.refresh_token),
        grant,
      );
      expect(one.statusCode).toBe(200);
      expect(two.statusCode).toBe(400);
      expect(two.json().error).toBe("invalid_grant");
      expect((await history(grant)).map((row) => row.end_reason)).toEqual(["rotated", "replay"]);
      expect((await reader.resolve(one.json().access_token)).statusCode).toBe(401);
      const tags = await fixture.pool.query(
        "SELECT count(*)::int AS changes FROM cache.tag_changes WHERE $1=ANY(tags)",
        [iamTags.grant(grant)],
      );
      expect(tags.rows[0].changes).toBeGreaterThanOrEqual(2);
    });

    it("SC-lv42 propagates an unavailable grant store through HTTP and immediately recovers", async () => {
      const current = await issue("outage");
      const api = oauth(reader.app, reader.platform);
      expect((await reader.resolve(current.access_token)).statusCode).toBe(200);
      const dependency = jest
        .spyOn(reader.kernel.repository.applicationTokenValidation, "readLiveState")
        .mockRejectedValue(new Error("synthetic dependency unavailable"));
      try {
        const failed = await reader.resolve(current.access_token);
        expect(failed.statusCode).toBe(503);
        expect(failed.headers["retry-after"]).toBe("1");
        expect(failed.json()).toEqual({ code: "AUTH_UNAVAILABLE" });
        for (const response of [
          await info(current.access_token),
          await api.headless("/account/sessions", undefined, current.access_token),
          await api.protocol("introspect", { token: current.access_token }),
          await api.protocol("revoke", { token: current.access_token }),
          await api.protocol("introspect", { token: current.refresh_token }),
        ]) {
          expect(response.statusCode).toBe(503);
          expect(response.headers["set-cookie"]).toBeUndefined();
          expect(response.json().error).toBe("temporarily_unavailable");
        }
      } finally {
        dependency.mockRestore();
      }
      expect((await reader.resolve(current.access_token)).statusCode).toBe(200);
      expect((await api.refresh(current.refresh_token)).statusCode).toBe(200);
    });

    it("SC-lv48 applies the same fractional database instant to both lifetimes", async () => {
      const remaining = (instant: string, refresh: string | null) =>
        remainingLifetime(
          fixture.db,
          { iat: 100, exp: 130 },
          refresh,
          sql`to_timestamp(${instant}::numeric)`,
        );
      const until = (ms: number) => new Date(ms).toISOString();
      expect(await remaining("103.2", until(115000))).toMatchObject({ access: 26, refresh: 11 });
      expect(await remaining("129", until(129999))).toMatchObject({ access: 1, refresh: 0 });
      expect(await remaining("129", null)).toMatchObject({ access: 1, refresh: null });
      await expect(remaining("129.000001", null)).rejects.toBeInstanceOf(InvalidGrant);
      await expect(remaining("129", until(129000))).rejects.toBeInstanceOf(InvalidGrant);
    });

    it.each(["rotate", "terminal"] as const)(
      "SC-lv56 refuses a source expiring just before the %s UPDATE without treating it as replay",
      async (kind) => {
        const original = await issue("expires-during-" + kind);
        const source = kind === "terminal" ? await narrow(original) : original;
        const { grant } = binding(source);
        const before = await history(grant);
        const { auth } = await writer.kernel.authRealms.resolveProtocol({ kind: "platform" });
        const invoke = auth.handler;
        let expired = 0;
        const gate = jest.spyOn(auth, "handler").mockImplementationOnce(async (request) => {
          const response = await invoke(request);
          const tx = iamTransactions(fixture.db).getConnection();
          const result = await tx.execute(sql`UPDATE iam.oauth_refresh_token
            SET expires_at=clock_timestamp() WHERE grant_id=${grant} AND revoked IS NULL RETURNING id`);
          expired = result.rows.length;
          return response;
        });
        try {
          const rejected = await oauth(writer.app, writer.platform).refresh(source.refresh_token);
          expect(expired).toBe(1);
          expect(rejected.statusCode).toBe(400);
          expect(rejected.json().error).toBe("invalid_grant");
          expect(rejected.json()).not.toHaveProperty("access_token");
          expect(await history(grant)).toEqual(before);
          expect((await reader.resolve(source.access_token)).statusCode).toBe(200);
        } finally {
          gate.mockRestore();
        }
      },
    );

    it("SC-lv48 charges signing time to both deadlines and honors a shorter provider refresh lifetime", async () => {
      const source = await issue("delayed-signature");
      const runtime = await writer.kernel.authRealms.resolveProtocol({ kind: "platform" });
      const { options } = await runtime.auth.$context;
      const oauthPlugin = options.plugins!.find((p) => p.id === "oauth-provider") as unknown as {
        options: { refreshTokenExpiresIn: number };
      };
      const ttl = oauthPlugin.options.refreshTokenExpiresIn;
      const handler = runtime.auth.handler;
      const slow = jest.spyOn(runtime.auth, "handler").mockImplementationOnce(async (request) => {
        const response = await handler(request);
        await delay(1100);
        return response;
      });
      try {
        oauthPlugin.options.refreshTokenExpiresIn = 15;
        const response = await oauth(writer.app, writer.platform).refresh(source.refresh_token);
        expect(response.statusCode).toBe(200);
        const result = response.json();
        const claims = decodeJwt(result.access_token);
        expect(result.expires_in).toBeLessThan(claims.exp! - claims.iat!);
        expect(result.refresh_token_expires_in).toBeGreaterThan(0);
        expect(result.refresh_token_expires_in).toBeLessThan(15);
        const {
          rows: [entry],
        } = await fixture.pool.query(
          `SELECT extract(epoch FROM expires_at)::integer AS expires FROM iam.oauth_refresh_token
           WHERE grant_id=$1 AND revoked IS NULL`,
          [binding(source).grant],
        );
        expect(entry.expires - result.refresh_token_expires_in).toBe(
          claims.exp! - result.expires_in,
        );
      } finally {
        slow.mockRestore();
        oauthPlugin.options.refreshTokenExpiresIn = ttl;
      }
    });

    it("SC-lv48 never lets an offline successor or the signed JWT exceed the session or grant", async () => {
      const original = await issue("deadlines");
      const { grant, sid } = binding(original);
      const {
        rows: [deadline],
      } = await fixture.pool.query(
        "UPDATE iam.auth_session SET expires_at=now()+interval '30 seconds' WHERE id=$1 RETURNING expires_at",
        [sid],
      );
      await fixture.pool.query(
        "UPDATE iam.oauth_grant SET expires_at=now()+interval '50 seconds' WHERE id=$1",
        [grant],
      );
      expect((await reader.resolve(original.access_token)).json().result.grant).toMatchObject({
        expirySource: "session",
        expiresAt: deadline.expires_at.getTime(),
      });
      const api = oauth(reader.app, reader.platform);
      const rotated = await api.refresh(original.refresh_token);
      expect(rotated.statusCode).toBe(200);
      const next = rotated.json();
      expect(next.expires_at).toBe(Math.floor(deadline.expires_at.getTime() / 1000));
      expect(next.refresh_token_expires_in).toBeGreaterThan(0);
      expect(next.refresh_token_expires_in).toBeLessThanOrEqual(30);
      expect(decodeJwt(next.access_token)).toMatchObject({
        exp: next.expires_at,
        aud: reader.platform.resource,
      });
      const expectedHash = createHash("sha512")
        .update(next.access_token)
        .digest()
        .subarray(0, 32)
        .toString("base64url");
      expect(decodeJwt(next.id_token).at_hash).toBe(expectedHash);
      const { rows } = await fixture.pool.query(
        "SELECT expires_at FROM iam.oauth_refresh_token WHERE grant_id=$1 AND revoked IS NULL",
        [grant],
      );
      expect(rows).toEqual([{ expires_at: deadline.expires_at }]);
      await fixture.pool.query("UPDATE iam.auth_session SET expires_at=now() WHERE id=$1", [sid]);
      expect((await writer.resolve(next.access_token)).json()).toEqual({ code: "SESSION_INVALID" });
      expect((await api.refresh(next.refresh_token)).json().error).toBe("invalid_grant");
      expect(await history(grant)).toHaveLength(2);
    });

    it("SC-lv49 preserves the current device and rejects a stale revoke-all after a new login", async () => {
      const original = await issue("devices");
      const { sid } = binding(original);
      const api = oauth(writer.app, writer.platform);
      const other = await api.signIn("devices@example.test", password);
      const leaf = binding(other);
      await fixture.pool.query(
        "UPDATE iam.oauth_refresh_token SET session_id=NULL WHERE grant_id=$1",
        [leaf.grant],
      );
      expect((await api.refresh(other.refresh_token)).json().error).toBe("invalid_grant");
      const revoke = (mode: "others" | "all") =>
        api.headless("/account/sessions/revoke-" + mode, {}, original.access_token);
      expect((await revoke("others")).json()).toEqual({ status: "revoked", revoked: 1 });
      expect((await revoke("others")).json()).toEqual({ status: "revoked", revoked: 0 });
      expect((await history(leaf.grant))[0]).toMatchObject({ ended: true, end_reason: "session" });
      expect((await reader.resolve(original.access_token)).statusCode).toBe(200);
      expect((await reader.resolve(other.access_token)).statusCode).toBe(401);
      expect((await revoke("all")).json()).toEqual({ status: "revoked", revoked: 1 });
      const latest = await api.signIn("devices@example.test", password);
      expect((await revoke("all")).statusCode).toBe(401);
      expect((await reader.resolve(latest.access_token)).statusCode).toBe(200);
      expect((await reader.resolve(original.access_token)).statusCode).toBe(401);
      expect((await api.refresh(original.refresh_token)).json().error).toBe("invalid_grant");
      const tags = await fixture.pool.query(
        "SELECT tags FROM cache.tag_changes WHERE $1=ANY(tags) AND $2=ANY(tags)",
        [iamTags.session(sid), iamTags.grant(binding(original).grant)],
      );
      expect(tags.rows).toHaveLength(1);
    });

    it("SC-8qs6 SC-lv49 requires a fresh decision for remote devices but keeps local logout available", async () => {
      const current = await issue("stale-device");
      const { sid } = binding(current);
      const api = oauth(writer.app, writer.platform);
      const login = () => api.signIn("stale-device@example.test", password);
      const other = await login();
      const sessionId = encodeGlobalIdByType(binding(other).sid, GlobalIdEntity.Session);
      await fixture.pool.query(
        "UPDATE iam.auth_session SET created_at=now()-interval '11 minutes' WHERE id=$1",
        [sid],
      );
      for (const action of ["revoke-all", "revoke-others", "revoke"]) {
        const response = await api.headless(
          "/account/sessions/" + action,
          action === "revoke" ? { sessionId } : {},
          current.access_token,
        );
        expect(response.statusCode).toBe(403);
        expect(response.json().error).toBe("reauthentication_required");
      }
      expect((await reader.resolve(current.access_token)).statusCode).toBe(200);
      expect((await reader.resolve(other.access_token)).statusCode).toBe(200);

      const fresh = await login();
      expect((await reader.resolve(other.access_token)).statusCode).toBe(200);
      expect(
        (await api.headless("/account/sessions/revoke", { sessionId }, fresh.access_token)).json(),
      ).toEqual({ status: "revoked", revoked: 1 });
      expect((await reader.resolve(other.access_token)).statusCode).toBe(401);
      expect(
        (await api.headless("/logout", { refresh_token: current.refresh_token })).json(),
      ).toEqual({ status: "logged_out" });
      expect((await reader.resolve(current.access_token)).statusCode).toBe(401);
      expect((await reader.resolve(fresh.access_token)).statusCode).toBe(200);
    });

    it("SC-lv49 a closed source grant cannot authorize a delayed credential or session command", async () => {
      const original = await issue("commands");
      const { user, grant } = binding(original);
      const signed = await writer.kernel.applicationTokenValidation.validateAdminAccessToken(
        original.access_token,
      );
      if (signed.status !== "active") {
        throw new Error("Missing OAuth grant");
      }
      const runtime = await writer.kernel.authRealms.resolve({ kind: "platform" });
      const accounts = new AuthAccountRepository(writer.kernel.db, writer.kernel.authDelivery);
      const sibling = await oauth(reader.app, reader.platform).signIn(
        "commands@example.test",
        password,
      );
      const repository = writer.kernel.repository;
      expect(
        await repository.applicationTokenValidation.revokeGrant(
          { kind: "platform", id: writer.realmId },
          grant,
        ),
      ).toBe(1);
      // Both requests passed verification before the grant was revoked. Recheck under lock.
      const source = { channel: "headless" as const, grant: signed };
      await expect(
        accounts.change(runtime, source, { operation: "sessions/revoke-all" }),
      ).rejects.toMatchObject({ code: "invalid_token" });
      await expect(
        accounts.change(runtime, source, {
          operation: "password/change",
          currentPassword: password,
          newPassword: random(),
        }),
      ).rejects.toMatchObject({ code: "invalid_token" });
      expect((await reader.resolve(sibling.access_token)).statusCode).toBe(200);
      expect(await repository.user.setStatus(user, "blocked")).toBe(true);
      expect((await reader.resolve(sibling.access_token)).statusCode).toBe(401);
      expect(await repository.user.setStatus(user, "active")).toBe(true);
      expect((await reader.resolve(sibling.access_token)).statusCode).toBe(401);
      expect(
        (await oauth(reader.app, reader.platform).refresh(sibling.refresh_token)).json().error,
      ).toBe("invalid_grant");
    });

    it("SC-lv45 commits one code redemption and closes only that grant on replay from another pool", async () => {
      const first = oauth(writer.app, writer.platform);
      const second = oauth(reader.app, reader.platform);
      const { id, verifier } = await first.start("openid profile");
      const login = await first.step(id, "password/sign-up", {
        email: "one-code@example.test",
        password,
        firstName: "Test",
      });
      const { code } = login.json();
      const {
        rows: [owner],
      } = await fixture.pool.query("SELECT id FROM iam.auth_user WHERE realm_id=$1 AND email=$2", [
        writer.realmId,
        "one-code@example.test",
      ]);
      // The winner waits at the owner lock. The loser must wait for the code lock
      // before it can read a new snapshot of the winner's committed grant.
      const results = await ordered(
        fixture,
        owner.id,
        () => first.exchange(code, verifier),
        () => second.exchange(code, verifier),
      );
      expect(results.map((r) => r.statusCode)).toEqual([200, 400]);
      expect(results.find((r) => r.statusCode === 400)?.json().error).toBe("invalid_grant");
      const token = results.find((r) => r.statusCode === 200)!.json<Tokens>();
      expect(token.refresh_token).toBeUndefined();
      expect((await reader.resolve(token.access_token)).statusCode).toBe(401);
      const { rows } = await fixture.pool.query(
        "SELECT revoked_at IS NOT NULL AS ended FROM iam.oauth_grant WHERE user_id=$1",
        [binding(token).user],
      );
      expect(rows).toEqual([{ ended: true }]);
    });

    it("rejects a provider continuation after its original operation has ended", async () => {
      const runtime = await writer.kernel.authRealms.resolveProtocol({ kind: "platform" });
      const manager = iamTransactions(fixture.db);
      const write = jest.fn(async () => {});
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let delayed!: Promise<void>;
      await manager.run(() =>
        runProvider(
          manager.getConnection(),
          {
            realm: runtime.realm,
            clientId: writer.platform.clientId,
            audience: runtime.resource,
            revision: runtime.configurationRevision,
            clientRevision: 1,
            previousSecret: false,
            grantType: "authorization_code",
            key: tokenKey(random(), "authorization_code"),
          },
          undefined,
          async () => {
            delayed = gate.then(() => {
              assertExchangeOpen(runtime.realm.id);
              return write();
            });
            return new Response(null, { status: 503 });
          },
        ),
      );
      release();
      await expect(delayed).rejects.toThrow("OAuth transaction is unavailable");
      expect(write).not.toHaveBeenCalled();
    });

    it("keeps an in-flight key read on the original connection when issuance fails", async () => {
      const runtime = await writer.kernel.authRealms.resolve({ kind: "platform" });
      const { adapter } = await runtime.auth.$context;
      const lock = await fixture.replicaPool.connect();
      let read: Promise<unknown> | undefined;
      let drained = false;
      try {
        await lock.query("BEGIN");
        await lock.query("LOCK TABLE iam.auth_jwks IN ACCESS EXCLUSIVE MODE");
        const manager = iamTransactions(fixture.db);
        const { response } = await manager.run(() =>
          runProvider(
            manager.getConnection(),
            {
              realm: runtime.realm,
              clientId: writer.platform.clientId,
              audience: runtime.resource,
              revision: runtime.configurationRevision,
              clientRevision: 1,
              previousSecret: false,
              grantType: "authorization_code",
              key: tokenKey(random(), "authorization_code"),
            },
            undefined,
            async () => {
              read = adapter.findMany({ model: "jwks", where: [] }).then(() => {
                drained = true;
              });
              try {
                const until = Date.now() + 3000;
                while (Date.now() < until) {
                  await lock.query("SELECT pg_stat_clear_snapshot()");
                  const result = await lock.query(`SELECT 1 FROM pg_stat_activity WHERE
                datname=current_database() AND pg_backend_pid()=ANY(pg_blocking_pids(pid))`);
                  if (result.rowCount) {
                    return new Response(null, { status: 503 });
                  }
                  await delay(5);
                }
                throw new Error("Missing blocked key read");
              } finally {
                setImmediate(() => void lock.query("COMMIT"));
              }
            },
          ),
        );
        expect(response.status).toBe(503);
        expect(drained).toBe(true);
        await read;
      } finally {
        await lock.query("ROLLBACK");
        lock.release();
      }
    });

    it.each(["missing refresh", "different refresh", "opaque access", "other grant"] as const)(
      "SC-lv50 rejects the provider result with %s and preserves the original code",
      async (failure) => {
        const api = oauth(writer.app, writer.platform);
        const { id, verifier } = await api.start();
        const login = await api.step(id, "password/sign-up", {
          email: "mismatch-" + failure.replace(" ", "-") + "@example.test",
          password,
          firstName: "Test",
        });
        const { code } = login.json();
        const sibling = await issue("sibling-" + failure.replace(" ", "-"));
        const { auth } = await writer.kernel.authRealms.resolveProtocol({ kind: "platform" });
        const handler = auth.handler;
        const change = jest.spyOn(auth, "handler").mockImplementationOnce(async (request) => {
          const response = await handler(request);
          const body = (await response.json()) as Record<string, unknown>;
          if (failure === "missing refresh") {
            delete body.refresh_token;
          }
          if (failure === "different refresh") {
            body.refresh_token = sibling.refresh_token;
          }
          if (failure === "opaque access") {
            body.access_token = random();
          }
          if (failure === "other grant") {
            body.access_token = sibling.access_token;
          }
          return Response.json(body);
        });
        try {
          const rejected = await api.exchange(code, verifier);
          expect(change).toHaveBeenCalledTimes(1);
          expect(rejected.statusCode).toBe(503);
          expect(rejected.json()).not.toHaveProperty("access_token");
          const result = await fixture.pool.query(
            "SELECT id FROM iam.oauth_grant WHERE authorization_code_id=$1",
            [tokenKey(code, "authorization_code")],
          );
          expect(result.rowCount).toBe(0);
        } finally {
          change.mockRestore();
        }
        const accepted = await api.tokens(code, verifier);
        expect((await reader.resolve(accepted.access_token)).statusCode).toBe(200);
        expect((await reader.resolve(sibling.access_token)).statusCode).toBe(200);
      },
    );

    if (process.env.IAM_MEASURE_REFRESH === "1") {
      it("measures refresh latency with and without OpenID final signing", async () => {
        for (const openid of [true, false]) {
          const api = oauth(writer.app, writer.platform);
          const initial = await issue("timing-" + openid);
          let current = openid ? initial : await narrow(initial, "profile offline_access");
          const { auth } = await writer.kernel.authRealms.resolveProtocol({ kind: "platform" });
          const sign = auth.api.signRealmTokens;
          let signingMs = 0;
          const signer = jest
            .spyOn(auth.api, "signRealmTokens")
            .mockImplementation(async (options) => {
              const start = performance.now();
              const result = await sign(options);
              signingMs += performance.now() - start;
              return result;
            });
          const total: number[] = [];
          const signing: number[] = [];
          try {
            for (let sample = -20; sample < 100; sample++) {
              quotaTime += 60_001;
              signingMs = 0;
              const start = performance.now();
              const reply = await api.refresh(current.refresh_token);
              const elapsed = performance.now() - start;
              expect(reply.statusCode).toBe(200);
              current = reply.json<Tokens>();
              if (sample >= 0) {
                total.push(elapsed);
                signing.push(signingMs);
              }
            }
            expect(signer).toHaveBeenCalledTimes(openid ? 120 : 0);
          } finally {
            signer.mockRestore();
          }
          function percentiles(values: number[]) {
            values.sort((a, b) => a - b);
            return { p50: values[49], p95: values[94], p99: values[98] };
          }
          process.stdout.write(
            JSON.stringify({
              mode,
              openid,
              samples: total.length,
              httpMs: percentiles(total),
              finalSignerMs: percentiles(signing),
            }) + "\n",
          );
        }
      }, 120_000);
    }

    it("SC-lv47 shares the identity and session locks while holding the grant exclusively", async () => {
      const current = await issue("shared-locks");
      const { grant, user, sid } = binding(current);
      const { auth } = await writer.kernel.authRealms.resolveProtocol({ kind: "platform" });
      const invoke = auth.handler;
      const inspect = jest.spyOn(auth, "handler").mockImplementationOnce(async (request) => {
        const pool = fixture.replicaPool;
        const shared = await pool.query(
          "SELECT s.id FROM iam.auth_user u JOIN iam.auth_session s ON s.user_id=u.id WHERE u.id=$1 AND s.id=$2 FOR SHARE NOWAIT",
          [user, sid],
        );
        expect(shared.rowCount).toBe(1);
        for (const [table, id] of [
          ["auth_user", user],
          ["auth_session", sid],
          ["oauth_grant", grant],
        ]) {
          await expect(
            pool.query("SELECT id FROM iam." + table + " WHERE id=$1 FOR UPDATE NOWAIT", [id]),
          ).rejects.toMatchObject({ code: "55P03" });
        }
        return invoke(request);
      });
      try {
        expect(
          (await oauth(writer.app, writer.platform).refresh(current.refresh_token)).statusCode,
        ).toBe(200);
        expect(inspect).toHaveBeenCalledTimes(1);
      } finally {
        inspect.mockRestore();
      }
    });

    it("reads a shared verification key once per response and reloads it on the next exchange", async () => {
      const { auth } = await writer.kernel.authRealms.resolveProtocol({ kind: "platform" });
      let current = await issue("key-reads");
      const api = oauth(writer.app, writer.platform);
      for (let attempt = 0; attempt < 2; attempt++) {
        const invoke = auth.handler;
        let reads!: () => number;
        let restore: (() => void) | undefined;
        const inspect = jest.spyOn(auth, "handler").mockImplementationOnce(async (request) => {
          const response = await invoke(request);
          const tx = iamTransactions(fixture.db).getConnection();
          const select = jest.spyOn(tx, "select");
          restore = () => select.mockRestore();
          reads = () =>
            select.mock.calls.filter(
              ([fields]) =>
                fields?.publicKey === jwks.publicKey && Object.keys(fields).length === 2,
            ).length;
          return response;
        });
        try {
          const result = await api.refresh(current.refresh_token);
          expect(result.statusCode).toBe(200);
          current = result.json<Tokens>();
          expect(current.id_token).toBeDefined();
          expect(reads()).toBe(1);
        } finally {
          restore?.();
          inspect.mockRestore();
        }
      }
    });

    it("SC-lv48 reuses the provider JWT when the audience and expiry already match", async () => {
      const current = await issue("single-signature");
      const { auth } = await writer.kernel.authRealms.resolveProtocol({ kind: "platform" });
      const signer = jest.spyOn(auth.api, "signRealmTokens");
      try {
        const next = await narrow(current, "profile offline_access");
        expect(signer).not.toHaveBeenCalled();
        expect(next.id_token).toBeUndefined();
        expect((await reader.resolve(next.access_token)).statusCode).toBe(200);
      } finally {
        signer.mockRestore();
      }
    });

    it("SC-lv50 rolls back a failed final signature after inserting the successor", async () => {
      const original = await issue("signing-failure");
      const { auth } = await writer.kernel.authRealms.resolveProtocol({ kind: "platform" });
      const api = oauth(writer.app, writer.platform);
      let observed = 0;
      const fail = jest.spyOn(auth.api, "signRealmTokens").mockImplementationOnce(async () => {
        const tx = iamTransactions(fixture.db).getConnection();
        const result = await tx.execute(sql`SELECT id FROM iam.oauth_refresh_token
          WHERE grant_id=${binding(original).grant} AND predecessor_id IS NOT NULL`);
        observed = result.rows.length;
        throw new Error("Synthetic signing failure");
      });
      try {
        expect((await api.refresh(original.refresh_token)).statusCode).toBe(503);
        expect(observed).toBe(1);
      } finally {
        fail.mockRestore();
      }
      expect(await history(binding(original).grant)).toEqual([
        { ended: false, end_reason: null, closed: false },
      ]);
      expect((await api.refresh(original.refresh_token)).statusCode).toBe(200);
    });

    it.each(["successor", "journal", "terminal"] as const)(
      "SC-lv50 rolls back the exchange when writing the %s fails",
      async (stage) => {
        const initial = await issue("fault-" + stage);
        const original = stage === "terminal" ? await narrow(initial) : initial;
        const { grant } = binding(original);
        const api = oauth(writer.app, writer.platform);
        const table = stage === "successor" ? "iam.oauth_refresh_token" : "cache.tag_changes";
        const previous = await history(grant);
        // This database and its fixtures are private to this suite.
        await fixture.pool.query(`
        CREATE FUNCTION iam.fail_${stage}() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'synthetic write failure'; END $$;
        CREATE TRIGGER fail_${stage} BEFORE INSERT ON ${table}
        FOR EACH ROW EXECUTE FUNCTION iam.fail_${stage}()`);
        try {
          const failed = await api.refresh(original.refresh_token);
          expect(failed.statusCode).toBe(503);
          expect(failed.json()).not.toHaveProperty("access_token");
          expect(failed.json()).not.toHaveProperty("refresh_token");
          expect(await history(grant)).toEqual(previous);
        } finally {
          await fixture.pool.query(`DROP TRIGGER fail_${stage} ON ${table}`);
        }
        expect((await api.refresh(original.refresh_token)).statusCode).toBe(200);
        expect(await history(grant)).toHaveLength(2);
      },
    );

    it("SC-lv48 rejects scope or resource expansion without consuming the predecessor", async () => {
      const api = oauth(writer.app, writer.platform);
      const original = await api.signIn(
        "restricted@example.test",
        password,
        true,
        "openid offline_access",
      );
      const form = {
        grant_type: "refresh_token",
        resource: writer.platform.resource,
        refresh_token: original.refresh_token,
      };
      expect((await api.protocol("token", { ...form, resource: "urn:wrong" })).statusCode).toBe(
        400,
      );
      for (const scope of ["openid email", "openid openid", "", "openid  offline_access"]) {
        const response = await api.protocol("token", { ...form, scope });
        expect(response.statusCode).toBe(400);
        expect(response.json().error).toBe("invalid_scope");
      }
      expect(await history(binding(original).grant)).toHaveLength(1);
      expect((await api.refresh(original.refresh_token)).statusCode).toBe(200);
    });

    it("SC-lv44 confines grant revocation to one headless login", async () => {
      const account = "shared-session@example.test";
      const otherDevice = await issue("shared-session");
      const api = oauth(writer.app, writer.platform);
      const first = await api.signIn(account, password);
      const second = await api.signIn(account, password);
      expect(binding(first).sid).not.toBe(binding(second).sid);
      expect(binding(first).grant).not.toBe(binding(second).grant);
      expect((await api.protocol("revoke", { token: first.refresh_token })).statusCode).toBe(200);
      expect((await reader.resolve(first.access_token)).statusCode).toBe(401);
      expect((await reader.resolve(second.access_token)).statusCode).toBe(200);
      const next = await api.refresh(second.refresh_token);
      expect(next.statusCode).toBe(200);
      for (let count = 0; count < 2; count++) {
        const logout = await api.headless("/logout", { refresh_token: second.refresh_token });
        expect(logout.json()).toEqual({ status: "logged_out" });
      }
      expect((await reader.resolve(next.json().access_token)).statusCode).toBe(401);
      expect((await reader.resolve(otherDevice.access_token)).statusCode).toBe(200);
      expect((await history(binding(second).grant)).map((row) => row.end_reason)).toEqual([
        "rotated",
        "session",
      ]);
    });

    it("serializes organization closure with logout before locking grants", async () => {
      const client = await writer.provision();
      const tokens = await oauth(writer.app, client).signIn(
        "org-close@example.test",
        password,
        true,
      );
      const { user, sid, grant } = binding(tokens);
      const applicationId = client.base.split("/").at(-1)!;
      const { realm } = await writer.kernel.authRealms.resolve({
        kind: "application",
        applicationId,
      });
      await claimed(fixture.db, { organizationId: realm.organizationId });
      const [closed] = await ordered(
        fixture,
        user,
        () => writer.kernel.repository.organization.delete(realm.organizationId),
        () =>
          reader.kernel.repository.applicationTokenValidation.revokeSession({
            realm,
            userId: user,
            sessionId: sid,
            revokedAt: new Date(),
          }),
      );
      expect(closed).toBe(true);
      expect((await history(grant))[0].closed).toBe(true);
      expect(
        (await fixture.pool.query("SELECT id FROM iam.auth_session WHERE id=$1", [sid])).rows,
      ).toHaveLength(0);
      const invalidated = await fixture.pool.query(
        "SELECT tags FROM cache.tag_changes WHERE $1=ANY(tags) AND $2=ANY(tags) AND $3=ANY(tags)",
        [iamTags.realm(realm.id), iamTags.session(sid), iamTags.grant(grant)],
      );
      expect(invalidated.rows).toHaveLength(1);
    });

    it.each(["OPERATOR", "BILLING", "DELETION"] as const)(
      "SC-tl14 SC-lv41 SC-lv43 SC-kg14 denies application access under %s and preserves logout",
      async (source) => {
        const client = await writer.provision();
        const api = oauth(writer.app, client);
        const remote = oauth(reader.app, client);
        const email = "paused-" + source.toLowerCase() + "@example.test";
        const original = await api.signIn(email, password, true);
        const second = await api.signIn(email, password);
        const started = await api.start();
        const response = await api.step(started.id, "password/sign-in", { email, password });
        expect(response.json().status).toBe("completed");
        const other = await writer.provision();
        const unrelated = await oauth(writer.app, other).signIn(email, password, true);
        const { realm } = await writer.kernel.authRealms.resolve({
          kind: "application",
          applicationId: client.base.split("/").at(-1)!,
        });
        if (realm.kind !== "application") {
          throw Error("Missing application");
        }
        const validate = () =>
          reader.kernel.applicationTokenValidation.validateAccessToken({
            realm,
            token: original.access_token,
            expectedAudience: client.resource,
          });
        expect((await validate()).status).toBe("active");
        // Warm both replicas. Write directly to avoid relying on cache invalidation.
        await fixture.pool.query(
          "INSERT INTO iam.project(id,organization_id,name,display_name,holds) VALUES(gen_random_uuid(),$1,$2,'Isolated',$3)",
          [realm.organizationId, "held-" + source.toLowerCase(), { OPERATOR: { active: true } }],
        );
        expect((await validate()).status).toBe("active");
        if (source === "DELETION") {
          await fixture.pool.query(
            `UPDATE iam.organization SET lifecycle_state='PENDING_DELETION',
            lifecycle_generation=1,request_id=gen_random_uuid(),cutoff_at=now(),
            purge_deadline_at=now()+interval '720 hours' WHERE id=$1`,
            [realm.organizationId],
          );
        } else {
          await fixture.pool.query("UPDATE iam.organization SET holds=$2 WHERE id=$1", [
            realm.organizationId,
            { [source]: { active: true } },
          ]);
        }
        expect((await validate()).status).toBe("invalid");
        expect(
          (await remote.headless("/transactions", remote.startFields().fields)).statusCode,
        ).toBe(404);
        expect((await remote.exchange(response.json().code, started.verifier)).statusCode).toBe(
          404,
        );
        expect((await remote.refresh(original.refresh_token)).statusCode).toBe(404);
        expect(
          (await remote.headless("/account/sessions", undefined, original.access_token)).statusCode,
        ).toBe(404);
        expect(
          (await remote.protocol("introspect", { token: original.access_token })).json().active,
        ).toBe(false);
        expect(
          (await remote.protocol("revoke", { token: original.refresh_token })).statusCode,
        ).toBe(200);
        expect((await history(binding(original).grant))[0].closed).toBe(true);
        expect(
          (await remote.headless("/logout", { refresh_token: second.refresh_token })).json(),
        ).toEqual({ status: "logged_out" });
        expect((await history(binding(second).grant))[0].closed).toBe(true);
        expect((await oauth(reader.app, other).refresh(unrelated.refresh_token)).statusCode).toBe(
          200,
        );
      },
    );

    it("SC-lv46 disabled clients and realms cannot restore their old grants", async () => {
      for (const entity of ["client", "realm"]) {
        const client = await writer.provision();
        const api = oauth(writer.app, client);
        const remote = oauth(reader.app, client);
        const original = await api.signIn("disabled@example.test", password, true);
        const applicationId = client.base.split("/").at(-1)!;
        const show = () => remote.headless("/account/sessions", undefined, original.access_token);
        expect((await show()).statusCode).toBe(200);
        if (entity === "client") {
          const change = (enabled: boolean) =>
            writer.clients.setManagedEnabled({
              applicationId,
              clientId: client.clientId,
              actorId: "fixture",
              enabled,
            });
          await change(false);
          expect((await show()).statusCode).toBe(401);
          await change(true);
        } else {
          await fixture.pool.query(
            "UPDATE iam.auth_realm SET enabled=false WHERE application_id=$1",
            [applicationId],
          );
          expect((await show()).statusCode).toBe(404);
          await fixture.pool.query(
            "UPDATE iam.auth_realm SET enabled=true WHERE application_id=$1",
            [applicationId],
          );
        }
        expect((await show()).statusCode).toBe(401);
        expect((await remote.refresh(original.refresh_token)).json().error).toBe("invalid_grant");
        expect((await history(binding(original).grant))[0].closed).toBe(true);
      }
    });

    it.each(["login", "revoke"] as const)(
      "SC-lv49 serializes a new device with revoke-all, %s first",
      async (first) => {
        const current = await issue("login-order-" + first);
        const { user } = binding(current);
        const next = random();
        // The provider and Headless use the same auth_session insert trigger.
        const login = async () =>
          (
            await fixture.replicaPool.query(
              `INSERT INTO iam.auth_session (id, realm_id, user_id, token, expires_at)
         VALUES ($1, $2, $3, $4, now() + interval '1 hour')`,
              [next, writer.realmId, user, random()],
            )
          ).rowCount;
        const api = oauth(writer.app, writer.platform);
        const revoke = async () =>
          (await api.headless("/account/sessions/revoke-all", {}, current.access_token)).json();
        const result =
          first === "login"
            ? await ordered(fixture, user, login, revoke)
            : await ordered(fixture, user, revoke, login);
        expect(result).toEqual(
          first === "login"
            ? [1, { status: "revoked", revoked: 2 }]
            : [{ status: "revoked", revoked: 1 }, 1],
        );
        expect(
          (await fixture.pool.query("SELECT id FROM iam.auth_session WHERE user_id=$1", [user]))
            .rows,
        ).toEqual(first === "login" ? [] : [{ id: next }]);
        expect((await reader.resolve(current.access_token)).statusCode).toBe(401);
        expect((await history(binding(current).grant))[0].closed).toBe(true);
      },
    );

    it("SC-lv43 ignores a late result on the other replica even without an invalidation signal", async () => {
      const token = await issue("late-read");
      const { grant } = binding(token);
      const repository = reader.kernel.repository.applicationTokenValidation;
      const read = repository.readLiveState.bind(repository);
      let resume!: () => void;
      let entered!: () => void;
      const snapshot = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const hold = new Promise<void>((resolve) => {
        resume = resolve;
      });
      const pending = jest
        .spyOn(repository, "readLiveState")
        .mockImplementationOnce(async (input) => {
          const state = await read(input);
          entered();
          await hold;
          return state;
        });
      const previous = reader.resolve(token.access_token);
      try {
        await Promise.race([
          snapshot,
          previous.then(() => {
            throw new Error("Missing live read");
          }),
        ]);
        expect(
          await writer.kernel.repository.applicationTokenValidation.revokeGrant(
            { kind: "platform", id: writer.realmId },
            grant,
          ),
        ).toBe(1);
        // No event and no version bump in this replica's MemoryCacheStore.
        expect((await reader.resolve(token.access_token)).statusCode).toBe(401);
        resume();
        expect((await previous).statusCode).toBe(200);
        store.bump([iamTags.grant(grant)]);
        expect((await reader.resolve(token.access_token)).statusCode).toBe(401);
      } finally {
        resume();
        pending.mockRestore();
        await previous;
      }
    });
  });
}
