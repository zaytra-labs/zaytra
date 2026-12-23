import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, randomUUID, sign } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { it } from "node:test";
import { snapshotRbacCatalog, registerRbacContribution, type ResourceName } from "@zaytra/rbac";
import {
  ADMIN_CONTEXT_MAX_GRANTS,
  AdminContextVerifier,
  authorizeAdminContext,
  parseResolvedAdminAccessContext,
  parseResolvedAdminAccessContextEnvelope,
  type ResolvedAdminAccessContext,
} from "@zaytra/request-context";
import { AdminContextSigner } from "./plugins/admin-context/AdminContextSigner.js";

import { accountOperation, createAdminContextPlugin } from "./plugins/admin-context/index.js";

for (const mode of ["off", "on"]) {
  it(
    "SC-lv43 SC-lv51 SC-lv52 verifies each request and signs only live contexts with cache " + mode,
    async (t) => {
      const { publicKey, privateKey } = generateKeyPairSync("ed25519");
      const verifier = new AdminContextVerifier({
        publicKeys: { test: publicKey.export({ type: "spki", format: "pem" }).toString() },
      });
      const serviceToken = randomBytes(32).toString("base64url");
      const bearer = randomBytes(32).toString("base64url");
      const organizationId = randomUUID();
      const grant = {
        id: randomUUID(),
        scopes: ["openid"],
        expiresAt: Math.floor(Date.now() / 1000) * 1000 + 30_000,
        expirySource: "token",
      };
      const envelope = {
        catalogFingerprint: snapshotRbacCatalog().fingerprint,
        result: {
          user: { id: "operator", name: "" },
          grant,
          sessionId: "session",
          organizationId,
          project: { id: randomUUID(), organizationId, name: "test", displayName: "Test" },
          permissions: [],
          isOrganizationOwner: true,
        },
        cache: { d: [], u: grant.expiresAt, complete: false, r: "live-authorization" },
      };
      let reply: { status: number; body: unknown; retry?: string } = {
        status: 200,
        body: envelope,
      };
      const requests: Record<string, string>[] = [];
      let release: (() => void) | undefined;
      let block: (() => void) | undefined;
      const server = createServer(async (req, res) => {
        if (
          req.url === "/internal/admin-context/owner-recovery" &&
          req.headers.authorization === "Bearer " + serviceToken
        ) {
          let raw = "";
          for await (const part of req) {
            raw += part;
          }
          const { accessToken, input } = JSON.parse(raw);
          if (accessToken !== bearer || input.operation !== "list") {
            return void res.writeHead(403).end();
          }
          return void res
            .writeHead(200, { "content-type": "application/json" })
            .end(JSON.stringify({ organizations: [] }));
        }
        if (
          req.headers.authorization !== "Bearer " + serviceToken ||
          req.url !== "/internal/admin-context/resolve"
        ) {
          res.writeHead(401).end();
          return;
        }
        let raw = "";
        for await (const part of req) {
          raw += part;
        }
        requests.push(JSON.parse(raw));
        const snapshot = reply;
        if (block) {
          const entered = block;
          block = undefined;
          await new Promise<void>((resolve) => {
            release = resolve;
            entered();
          });
        }
        res
          .writeHead(snapshot.status, {
            "content-type": "application/json",
            ...(snapshot.retry ? { "retry-after": snapshot.retry } : {}),
          })
          .end(JSON.stringify(snapshot.body));
      });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      assert.ok(address && typeof address === "object");
      const values = {
        CACHE_MODE: mode,
        ADMIN_CONTEXT_RESOLVER_URL: "http://127.0.0.1:" + address.port,
        ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN: serviceToken,
        ADMIN_CONTEXT_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
        ADMIN_CONTEXT_ACTIVE_KID: "test",
      };
      const previous = new Map(Object.keys(values).map((name) => [name, process.env[name]]));
      Object.assign(process.env, values);
      const logs: unknown[] = [];
      try {
        const gateway = createAdminContextPlugin({
          logger: { error: (attrs) => logs.push(attrs), warn: (attrs) => logs.push(attrs) },
        });
        const invoke = async (authorization?: string) => {
          const id = randomUUID();
          const request = new Request("http://gateway.test/graphql", {
            method: "POST",
            headers: {
              ...(authorization === undefined ? {} : { authorization }),
              "x-request-id": id,
              "x-project-name": "test",
              "x-organization-id": "selected",
            },
          });
          let response: Response | undefined;
          await gateway.plugin.onRequest!({
            request,
            fetchAPI: { Response },
            endResponse: (value: Response) => {
              response = value;
            },
          } as never);
          return {
            id,
            response: response as Response | undefined,
            signed: gateway.contextFor(request),
          };
        };
        const recovery = async (headers: Record<string, string>, body: object) => {
          const request = new Request("http://gateway.test/graphql", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-zaytra-owner-recovery": "1",
              ...headers,
            },
            body: JSON.stringify(body),
          });
          let response: Response | undefined;
          await gateway.plugin.onRequest!({
            request,
            fetchAPI: { Response },
            endResponse: (r: Response) => {
              response = r;
            },
          } as never);
          assert.equal(gateway.contextFor(request), undefined);
          assert.ok(response);
          return response;
        };
        const auth = { authorization: "Bearer " + bearer };
        const list = { operation: "list" };
        const result = await recovery(auth, list);
        assert.equal(result.headers.get("cache-control"), "no-store");
        assert.deepEqual(await result.json(), { organizations: [] });
        assert.equal((await recovery({}, list)).status, 401);
        assert.equal(
          (await recovery({ ...auth, "x-organization-id": "selected" }, list)).status,
          403,
        );
        assert.equal(
          (await recovery(auth, { ...list, query: "{ currentUser { id } }" })).status,
          400,
        );
        assert.equal((await recovery(auth, { operation: "balance", organizationId })).status, 403);
        assert.equal((await invoke()).signed, undefined);
        for (const header of ["", "Bearer", "Basic unsupported", "Bearer one, Bearer two"]) {
          const invalid = await invoke(header);
          assert.ok(invalid.response);
          assert.equal(invalid.response.status, 401);
          assert.equal((await invalid.response.json()).errors[0].extensions.code, "TOKEN_INVALID");
        }
        assert.equal(requests.length, 0);
        const send = () => invoke("Bearer " + bearer);
        for (let count = 0; count < 2; count++) {
          const allowed = await send();
          assert.equal(allowed.response, undefined);
          assert.ok(allowed.signed);
          const context = verifier.verify(allowed.signed);
          assert.equal(context.jti, allowed.id);
          assert.equal(context.sessionId, "session");
          assert.deepEqual(context.grant, grant);
          assert.ok(context.exp * 1000 <= grant.expiresAt);
          assert.equal(JSON.stringify(context).includes(bearer), false);
          assert.equal(requests[count].organizationId, "selected");
          assert.equal(requests[count].projectName, "test");
        }
        assert.equal(requests.length, 2);
        const entered = new Promise<void>((resolve) => {
          block = resolve;
        });
        const prior = send();
        await entered;
        reply = { status: 401, body: { code: "GRANT_REVOKED" } };
        const rejected = await send();
        assert.equal(rejected.response?.status, 401);
        assert.equal(rejected.signed, undefined);
        release?.();
        assert.ok((await prior).signed);
        assert.equal((await send()).response?.status, 401);
        // A whole-second JWT deadline remains usable until that second. A shorter
        // session or grant can leave no safe whole second to sign for the subgraph.
        const tick = Math.floor(Date.now() / 1000) * 1000;
        const clock = t.mock.method(Date, "now", () => tick + 800);
        const setDeadline = (expirySource: string, expiresAt: number) => {
          reply = {
            status: 200,
            body: {
              ...envelope,
              result: { ...envelope.result, grant: { ...grant, expirySource, expiresAt } },
            },
          };
        };
        try {
          setDeadline("token", tick + 1000);
          const live = await send();
          assert.ok(live.signed);
          assert.equal(verifier.verify(live.signed).exp, tick / 1000 + 1);
          const priorLogs = logs.length;
          const expectExpired = async (cause: string, deadline: number, code: string) => {
            setDeadline(cause, deadline);
            const expired = await send();
            assert.equal(expired.signed, undefined);
            assert.ok(expired.response);
            assert.equal(expired.response.status, 401);
            assert.equal((await expired.response.json()).errors[0].extensions.code, code);
          };
          await expectExpired("token", tick, "TOKEN_EXPIRED");
          await expectExpired("session", tick + 900, "SESSION_INVALID");
          await expectExpired("grant", tick + 900, "GRANT_REVOKED");
          assert.equal(logs.length, priorLogs);
        } finally {
          clock.mock.restore();
        }
        for (const [status, code, clientStatus, clientCode, retry] of [
          [401, "TOKEN_EXPIRED", 401, "TOKEN_EXPIRED"],
          [401, "TOKEN_INVALID", 401, "TOKEN_INVALID"],
          [401, "SESSION_INVALID", 401, "SESSION_INVALID"],
          [403, "ADMIN_CONTEXT_SCOPE_INVALID", 403, "ADMIN_CONTEXT_SCOPE_INVALID"],
          [401, "UNAUTHORIZED", 503, "AUTH_UNAVAILABLE"],
          [429, "RATE_LIMITED", 429, "RATE_LIMITED", "13"],
          [503, "AUTH_UNAVAILABLE", 503, "AUTH_UNAVAILABLE", "2"],
          [500, "TOKEN_EXPIRED", 503, "AUTH_UNAVAILABLE"],
          [200, "malformed", 503, "AUTH_UNAVAILABLE"],
        ] as const) {
          reply = { status, body: { code, detail: "private diagnostic" }, retry };
          const failed = await send();
          assert.equal(failed.signed, undefined);
          assert.equal(failed.response?.status, clientStatus);
          assert.equal(failed.response?.headers.get("x-zaytra-execution"), "rejected");
          assert.equal(failed.response?.headers.get("retry-after"), retry ?? null);
          assert.equal(failed.response?.headers.get("cache-control"), "no-store");
          assert.deepEqual(await failed.response?.json(), {
            data: null,
            errors: [{ message: clientCode, extensions: { code: clientCode } }],
          });
        }
        assert.ok(
          logs.some(
            (entry) =>
              typeof entry === "object" &&
              entry !== null &&
              "result_code" in entry &&
              entry.result_code === "AUTH_CONFIGURATION_ERROR",
          ),
        );
        reply = { status: 200, body: envelope };
        assert.ok((await send()).signed);
        for (const value of [bearer, serviceToken, "private diagnostic"]) {
          assert.equal(JSON.stringify(logs).includes(value), false);
        }
      } finally {
        release?.();
        for (const [name, value] of previous) {
          if (value === undefined) {
            delete process.env[name];
          } else {
            process.env[name] = value;
          }
        }
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  );
}

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const signingKey = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const verifyKey = publicKey.export({ type: "spki", format: "pem" }).toString();
const organizationId = randomUUID();
const project = { id: randomUUID(), organizationId, name: "test-project", displayName: "Project" };
const selection = {
  tokenHash: "fixture",
  sub: "member",
  sid: "session",
  organizationId,
  projectName: project.name,
};
const domain = `project:${project.id}` as const;
const names = Array.from(
  { length: ADMIN_CONTEXT_MAX_GRANTS + 1 },
  (_, i) => `project.test-invoices-${String(i).padStart(3, "0")}`,
);
registerRbacContribution("invoice-fixture", {
  resources: Object.fromEntries(
    names.map((name) => [name, { displayName: name, description: "Test" }]),
  ),
});
function context(count = 1): ResolvedAdminAccessContext {
  return {
    user: { id: selection.sub, name: "User" },
    sessionId: selection.sid,
    grant: {
      id: randomUUID(),
      scopes: ["openid"],
      expiresAt: Date.now() + 120000,
      expirySource: "session",
    },
    organizationId,
    project,
    isOrganizationOwner: false,
    permissions: names
      .slice(0, count)
      .map((resource) => ({ domain, resource: resource as ResourceName, action: "read" })),
  };
}

it("SC-crb1 checks unique canonical triples, length and project identity", () => {
  for (const count of [255, 256, 257, ADMIN_CONTEXT_MAX_GRANTS]) {
    assert.equal(parseResolvedAdminAccessContext(context(count)).permissions.length, count);
  }
  assert.throws(() => parseResolvedAdminAccessContext(context(ADMIN_CONTEXT_MAX_GRANTS + 1)));
  const input = context();
  assert.throws(() =>
    parseResolvedAdminAccessContext({
      ...input,
      permissions: [...input.permissions, ...input.permissions],
    }),
  );
  assert.throws(() =>
    parseResolvedAdminAccessContext({ ...input, project: { ...project, displayName: undefined } }),
  );
  const upper = `project:${project.id.toUpperCase()}`;
  assert.throws(() =>
    parseResolvedAdminAccessContext({
      ...input,
      project: { ...project, id: project.id.toUpperCase() },
      permissions: [{ ...input.permissions[0], domain: upper }],
    }),
  );
});

it("SC-crb3 SC-rb23 signs compact grants with exact resource names and distinct scopes", () => {
  const signer = new AdminContextSigner("key", signingKey);
  const verifier = new AdminContextVerifier({ publicKeys: { key: verifyKey } });
  const permissions = context(100).permissions.flatMap((entry) =>
    (["read", "write", "admin"] as const).map((action) => ({ ...entry, action })),
  );
  const input: ResolvedAdminAccessContext = {
    ...context(),
    permissions: [
      ...permissions,
      ...(["read", "write"] as const).map((action) => ({
        domain: "org" as const,
        resource: "org.profile" as const,
        action,
      })),
      ...(["read", "write", "admin"] as const).map((action) => ({
        domain: "org" as const,
        resource: "project.profile" as const,
        action,
      })),
      { domain, resource: "project.profile", action: "read" },
    ],
  };
  const token = signer.sign(input, "request");
  assert.ok(token.length < 8192);
  const claims = verifier.verify(token);
  assert.equal(claims.schemaVersion, 4);
  assert.deepEqual(claims.user, input.user);
  assert.deepEqual(claims.project, input.project);
  assert.equal(claims.permissions.length, input.permissions.length);
  for (const grant of input.permissions) {
    assert.ok(authorizeAdminContext(claims, grant));
  }
  assert.equal(
    authorizeAdminContext(claims, { domain: "org", resource: "org.profile", action: "admin" }),
    false,
  );
  assert.equal(
    authorizeAdminContext(claims, { domain, resource: "project.profile", action: "write" }),
    false,
  );
  assert.equal(
    authorizeAdminContext(claims, {
      domain: `project:${randomUUID()}`,
      resource: "project.profile",
      action: "read",
    }),
    false,
  );
  assert.throws(
    () => signer.sign({ ...input, permissions: [permissions[2]!] }, "request"),
    /hierarchy/,
  );
  const all = context(ADMIN_CONTEXT_MAX_GRANTS).permissions.flatMap((grant) =>
    (["read", "write", "admin"] as const).map((action) => ({ ...grant, action })),
  );
  assert.equal(
    parseResolvedAdminAccessContext({ ...input, permissions: all }).permissions.length,
    3072,
  );
  assert.throws(() => signer.sign({ ...input, permissions: all }, "request"), /too large/);
});

it("SC-crb5 rejects signed incompatible catalogs, versions and malformed grants", () => {
  const signer = new AdminContextSigner("key", signingKey);
  const verifier = new AdminContextVerifier({ publicKeys: { key: verifyKey } });
  const [header, payload] = signer.sign(context(), "request").split(".");
  const data = JSON.parse(Buffer.from(payload!, "base64url").toString("utf8"));
  assert.equal(data.user.id, undefined);
  assert.equal(data.project.organizationId, undefined);
  assert.deepEqual(data.permissions.project.read, [names[0]]);
  const group = data.permissions.project;
  for (const override of [
    { catalogFingerprint: "other", isOrganizationOwner: true },
    { schemaVersion: 1 },
    { schemaVersion: 2 },
    { schemaVersion: 3 },
    { mode: "OPERATOR" },
    { roleEpoch: 5 },
    { project: null },
    { user: { ...data.user, id: "other" } },
    ...[
      { write: [names[0]] },
      { read: ["org.profile"] },
      { read: ["project.*"] },
      { admin: ["project.unregistered"] },
      { unknown: [] },
    ].map((delta) => ({ permissions: { ...data.permissions, project: { ...group, ...delta } } })),
  ]) {
    const body =
      header + "." + Buffer.from(JSON.stringify({ ...data, ...override })).toString("base64url");
    const signature = sign(null, Buffer.from(body), privateKey).toString("base64url");
    assert.throws(() => verifier.verify(body + "." + signature));
  }
});

function atLimit() {
  // Payload byte length depends on UTF-8 and base64url rounding, including the header's kid.
  for (const kid of ["a", "ab", "abc", "abcd"]) {
    const signer = new AdminContextSigner(kid, signingKey);
    for (let n = 1; n <= ADMIN_CONTEXT_MAX_GRANTS; n++) {
      const value = context(n);
      let base: number;
      try {
        base = signer.sign(value, "x").length;
      } catch (error) {
        assert.match(String(error), /too large/);
        break;
      }
      const bytes = Math.floor(((16_384 - base) * 3) / 4) + value.user.name.length;
      for (let i = bytes - 1; i <= bytes + 1; i++) {
        if (i < 5 || i > 1024) {
          continue;
        }
        const candidate = {
          ...value,
          user: { ...value.user, name: "Caf\u00e9" + "x".repeat(i - 5) },
        };
        try {
          if (signer.sign(candidate, "x").length === 16_384) {
            return { signer, kid, candidate };
          }
        } catch {
          break;
        }
      }
    }
  }
  throw new Error("Missing exact compact JWS boundary fixture");
}

it("SC-crb3 checks the complete JWS under, at and above 16,384 characters for each request", () => {
  const { signer, kid, candidate } = atLimit();
  const verifier = new AdminContextVerifier({ publicKeys: { [kid]: verifyKey } });
  const below = {
    ...candidate,
    user: { ...candidate.user, name: candidate.user.name.slice(0, -1) },
  };
  assert.ok(signer.sign(below, "x").length < 16_384);
  assert.equal(verifier.verify(signer.sign(below, "x")).user.name, below.user.name);
  const exact = signer.sign(candidate, "x");
  assert.equal(exact.length, 16_384);
  assert.equal(verifier.verify(exact).permissions.length, candidate.permissions.length);
  assert.throws(() => verifier.verify(exact + "x"), /too large/);
  assert.throws(() => signer.sign(candidate, "xx"), /too large/);
  assert.equal(verifier.verify(signer.sign(candidate, "y")).jti, "y");
});

it("SC-crb5 rejects a response from an incompatible IAM catalog before signing", () => {
  assert.throws(
    () =>
      parseResolvedAdminAccessContextEnvelope({
        catalogFingerprint: "other",
        result: context(),
        cache: { d: [], u: Date.now() + 30000, complete: false, r: "live-authorization" },
      }),
    /catalogs differ/,
  );
});

it("SC-q4py accepts only bounded single-purpose payment requests", async () => {
  const input = (body: unknown) =>
    accountOperation(
      new Request("http://gateway.test/graphql", {
        method: "POST",
        headers: { "content-type": "application/json", "x-zaytra-owner-recovery": "1" },
        body: JSON.stringify(body),
      }),
    );
  const balance = { operation: "balance", organizationId: "selected" };
  const payment = { ...balance, operation: "payment", commandKey: randomUUID() };
  assert.deepEqual(await input(balance), balance);
  assert.deepEqual(await input(payment), payment);
  for (const body of [
    [payment],
    { ...payment, amountMinor: 1 },
    { ...payment, commandKey: "other" },
    { ...payment, projectId: "project" },
    { ...balance, organizationId: "x".repeat(4096) },
    { ...payment, ownerUserId: "other" },
    { ...payment, operation: "portal" },
    { ...payment, query: "{apps}" },
  ]) {
    await assert.rejects(input(body));
  }
});
