import { BrokerTransportError, consoleLogger, KernelError } from "@zaytra/service-runtime";
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { decodeJwt } from "jose";
import { randomUUID } from "node:crypto";
import { BrokerApplicationAuthAuditAdapter } from "../infrastructure/audit/BrokerApplicationAuthAuditAdapter.js";
import { ApplicationAuthAdminManagementService } from "../services/ApplicationAuthAdminManagementService.js";
import { ApplicationAuthAdminMutationRepository } from "../repositories/ApplicationAuthAdminMutationRepository.js";
import { ApplicationOAuthClientManagementService } from "../services/ApplicationOAuthClientManagementService.js";
import { iamTransactions } from "../infrastructure/db/database.js";
import type { ApplicationAuthAdminAuditRecord } from "../services/ApplicationAuthAdminAuditPort.js";
import { securityTransactionStatus } from "../infrastructure/audit/securityTransaction.js";
import { ApplicationAuthRateLimitError } from "../services/ApplicationAuthRateLimiter.js";
import { realmDatabase, type RealmDatabase } from "./support/realmDatabase.js";
import { oauth, random, realmHttp, type AuthServer } from "./support/realmHttp.js";

const url = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;

integration("IAM security reporting to Audit", () => {
  let fixture: RealmDatabase;
  let server: AuthServer;
  beforeAll(async () => {
    fixture = await realmDatabase(url!);
    server = await realmHttp(fixture);
  }, 30000);
  beforeEach(() => {
    server.audit.length = 0;
  });
  afterAll(async () => {
    await server?.close();
    await fixture?.close();
  });

  async function interrupt(
    condition: AuthServer["auditTransport"]["reject"],
    operation: () => Promise<void>,
  ) {
    server.auditTransport.reject = condition;
    try {
      await operation();
    } finally {
      server.auditTransport.reject = () => false;
    }
  }

  async function status(transaction: { source: string; xid: string }) {
    const response = await securityTransactionStatus(
      fixture.second,
      "test",
      { instanceId: "test", transactions: [transaction] },
      { caller: { kind: "action", service: "audit" } },
    );
    return response.transactions[0]?.status;
  }

  it("SC-s7rd refuses readiness when Audit cannot acknowledge its probe", async () => {
    server.auditTransport.ready = false;
    try {
      const unavailable = await server.app.send({ method: "GET", url: "/healthz" });
      expect(unavailable.statusCode).toBe(503);
      expect(unavailable.json()).toEqual({ status: "unavailable", service: "iam" });
    } finally {
      server.auditTransport.ready = true;
    }
    const ready = await server.app.send({ method: "GET", url: "/healthz" });
    expect(ready.statusCode).toBe(200);
    expect(ready.json()).toEqual({ status: "ok", service: "iam" });
    expect(server.audit).toEqual([]);
  });

  it("SC-s7ag binds administration to the outer transaction and retries only the receipt", async () => {
    const manager = iamTransactions(fixture.db);
    const sent: Array<{
      event: { eventId: string; transaction: { source: string; xid: string } };
    }> = [];
    const broker = {
      async call<TResult>(name: string, input?: unknown): Promise<TResult> {
        expect(name).toBe("audit.recordIamSecurity");
        const message = input as (typeof sent)[number];
        sent.push(message);
        if (sent.length === 1) {
          throw new BrokerTransportError("Lost acknowledgement");
        }
        return { instanceId: "test", eventId: message.event.eventId } as TResult;
      },
    };
    const writer = new BrokerApplicationAuthAuditAdapter(broker, fixture.db, "test");
    const record: ApplicationAuthAdminAuditRecord = {
      recordId: randomUUID(),
      schemaVersion: 1,
      occurredAt: new Date().toISOString(),
      category: "application_auth_admin",
      action: "oauth_client_secret_rotate",
      outcome: "success",
      reasonCategory: "success",
      organizationId: randomUUID(),
      applicationId: randomUUID(),
      actorType: "platform_admin",
      actorId: random(),
      targetType: "oauth_client",
      targetId: random(),
      requestId: random(),
      safeDiff: { changedFields: ["clientSecret"] },
    };
    await expect(writer.append(record)).rejects.toThrow("Missing IAM transaction");
    await expect(
      manager.run(async () => {
        await manager.run(() => writer.append(record));
        throw new Error("Group refused");
      }),
    ).rejects.toThrow("Group refused");
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[0]!.event).toMatchObject({
      eventId: record.recordId,
      phase: "administration",
      outcome: "pending",
    });
    for (const raw of [record.actorId!, record.targetId!, record.requestId]) {
      expect(JSON.stringify(sent)).not.toContain(raw);
    }
    const transaction = sent[0]!.event.transaction;
    expect(await status(transaction)).toBe("aborted");
    await writer.append({
      ...record,
      recordId: randomUUID(),
      outcome: "failure",
      reasonCategory: "invalid_input",
    });
    expect(sent.at(-1)!.event).not.toHaveProperty("transaction");
    expect(sent.at(-1)!.event).toMatchObject({ outcome: "failure" });
    for (const caller of [
      { kind: "event", service: "audit" },
      { kind: "action", service: "other" },
    ] as const) {
      await expect(
        securityTransactionStatus(
          fixture.db,
          "test",
          { instanceId: "test", transactions: [transaction] },
          { caller },
        ),
      ).rejects.toThrow("FORBIDDEN");
    }
    expect(await status({ ...transaction, source: randomUUID() })).toBeNull();
    const log = jest.spyOn(consoleLogger, "error").mockImplementation(() => {});
    const reject = jest.spyOn(broker, "call");
    try {
      for (const code of [
        "IAM_AUDIT_INVALID",
        "IAM_AUDIT_FORBIDDEN",
        "IAM_AUDIT_ATTEMPT_MISMATCH",
        "IAM_AUDIT_CONFLICT",
      ]) {
        reject.mockRejectedValueOnce(new KernelError("private diagnostic", code));
        await expect(
          writer.append({ ...record, outcome: "failure", reasonCategory: "invalid_input" }),
        ).rejects.toMatchObject({ code: "ADMIN_AUDIT_UNAVAILABLE" });
        expect(log).toHaveBeenLastCalledWith(
          { code, attempt: 1, retry: false },
          expect.any(String),
        );
      }
      expect(reject).toHaveBeenCalledTimes(4);
      expect(JSON.stringify(log.mock.calls)).not.toContain("private diagnostic");
    } finally {
      log.mockRestore();
      reject.mockRestore();
    }
  });

  it("SC-s7tx validates outside the IAM transaction and stops after an unavailable administrative receipt", async () => {
    const client = await server.provision();
    const applicationId = client.base.split("/").at(-1)!;
    const runtime = await server.kernel.authRealms.resolve({ kind: "application", applicationId });
    if (runtime.realm.kind !== "application") {
      throw new Error("Missing application realm");
    }
    const { organizationId } = runtime.realm;
    const scope = { organizationId, applicationId };
    const actor = { id: randomUUID(), requestId: randomUUID() };
    const manager = iamTransactions(fixture.db);
    const repository = new ApplicationAuthAdminMutationRepository(
      fixture.db,
      manager,
      server.kernel.applicationAuthKeyring,
    );
    const authorizer = {
      subject: actor.id,
      authorize: async () => true,
      authorizeProtectedResource: async () => true,
    };
    const writer = new BrokerApplicationAuthAuditAdapter(server.auditTransport, fixture.db, "test");
    const external = jest.fn(async () => {
      expect(manager.isInTransaction()).toBe(false);
      return { status: "valid" as const };
    });
    const service = new ApplicationAuthAdminManagementService(
      repository,
      server.kernel.repository.applicationUser,
      manager,
      authorizer,
      writer,
      { validate: external },
      { isConfiguredForApplication: async () => false },
      { invalidateApplication: () => {}, invalidateUser: () => {} },
    );
    const oauthClients = new ApplicationOAuthClientManagementService(
      server.clients,
      manager,
      authorizer,
      writer,
      { invalidate: () => {} },
    );
    const provider = "facebook";
    const clientSecret = random();
    await service.configureProvider(
      {
        ...scope,
        provider,
        clientId: "test-app",
        clientSecret,
        scopes: ["email", "public_profile"],
      },
      actor,
    );
    const append = jest.spyOn(writer, "append");
    try {
      expect(await service.validateProvider({ ...scope, provider }, actor)).toMatchObject({
        status: "valid",
      });
      expect(external).toHaveBeenCalledTimes(1);
      const event = (
        await fixture.pool.query(
          "SELECT security FROM audit.platform_audit_entries WHERE action = 'provider_validate' AND security->>'applicationId' = $1",
          [applicationId],
        )
      ).rows;
      expect(event).toHaveLength(1);
      expect(event[0].security).toMatchObject({ outcome: "success", safeDiff: { provider } });
      expect(event[0].security).not.toHaveProperty("transaction");
      expect(JSON.stringify(event)).not.toContain(clientSecret);
      for (const change of [
        () => service.updateApplication({ ...scope, displayName: "Renamed" }, actor),
        () => oauthClients.rotateServiceManagedWebClientSecret(scope, actor),
        () => service.validateProvider({ ...scope, provider }, actor),
      ]) {
        append.mockClear().mockRejectedValueOnce(new Error("Audit unavailable"));
        await expect(change()).rejects.toMatchObject({ code: "ADMIN_AUDIT_UNAVAILABLE" });
        expect(append).toHaveBeenCalledTimes(1);
        expect(append.mock.calls[0]![0].outcome).toBe("success");
      }
    } finally {
      append.mockRestore();
    }
  });

  it("SC-s7re separates untrusted route failures from resolved tenant evidence", async () => {
    const response = await server.app.send({
      method: "POST",
      url: "/auth/applications/not-an-application/headless/v1/transactions",
      payload: {},
    });
    expect(response.statusCode).toBe(404);
    const rejected = server.audit.find(
      (item) => item.phase === "rejected" && item.mode === "application",
    );
    expect(rejected).toBeDefined();
    for (const field of ["realmId", "organizationId", "applicationId"]) {
      expect(rejected).not.toHaveProperty(field);
    }
  });

  it("SC-s7au SC-s7sc classifies concurrent attempts without retaining request material", async () => {
    const admin = oauth(server.app, server.platform);
    const client = await server.provision();
    const app = oauth(server.app, client);
    const email = "security@example.test";
    const password = random();
    const grant = await admin.signIn(email, password, true);
    const rawId = decodeJwt(grant.access_token).sub!;
    const wrong = random();
    const start = await admin.start();
    const requestId = random();
    const [rejected, registered] = await Promise.all([
      admin.headless(
        "/transactions/" + start.id + "/password/sign-in",
        {
          email,
          password: wrong,
        },
        undefined,
        { "x-request-id": requestId },
      ),
      app.signIn(email, password, true),
    ]);
    expect(rejected.json().error).toBe("invalid_grant");
    const limiter = jest.spyOn(server.kernel.applicationAuthRateLimiter, "assertHeadlessClient");
    try {
      for (const status of [429, 503] as const) {
        limiter.mockRejectedValueOnce(
          new ApplicationAuthRateLimitError(
            status,
            1,
            status === 429 ? "slow_down" : "temporarily_unavailable",
          ),
        );
        expect(
          (await admin.step(start.id, "password/sign-in", { email, password })).statusCode,
        ).toBe(status);
      }
    } finally {
      limiter.mockRestore();
    }
    const invalid = await admin.protocol(
      "token",
      { grant_type: "authorization_code" },
      {
        authorization: "Basic " + Buffer.from("unknown:" + wrong).toString("base64"),
      },
    );
    expect(invalid.statusCode).toBe(401);
    const rows = server.audit.filter((e) => e.phase === "result");
    for (const reason of ["invalid_credentials", "rate_limited", "unavailable"]) {
      expect(
        rows.filter((item) => item.reasonCategory === reason && item.action === "sign_in"),
      ).toEqual([
        expect.objectContaining({
          safeDiff: expect.objectContaining({ method: "password" }),
          mode: "platform",
          outcome: "failure",
          providerEntered: reason === "invalid_credentials",
        }),
      ]);
    }
    expect(rows).toContainEqual(
      expect.objectContaining({
        action: "oauth_exchange",
        reasonCategory: "invalid_client",
        outcome: "failure",
      }),
    );
    expect(rows).toContainEqual(
      expect.objectContaining({
        mode: "application",
        action: "sign_up",
        applicationId: client.base.split("/").pop(),
        organizationId: expect.any(String),
        actorId: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    );
    expect(
      rows.some(
        (item) => item.mode === "platform" && ("applicationId" in item || "organizationId" in item),
      ),
    ).toBe(false);
    const events = server.audit;
    const journal = JSON.stringify(events);
    for (const value of [
      rawId,
      email,
      password,
      wrong,
      requestId,
      start.id,
      start.verifier,
      client.clientId,
      client.authorization,
      grant.access_token,
      grant.refresh_token,
      grant.id_token,
      registered.access_token,
    ]) {
      expect(journal).not.toContain(value);
    }
    for (const attempt of events.filter((item) => item.phase === "started")) {
      const facts = events.filter((item) => item.attemptId === attempt.attemptId);
      expect(facts.filter((item) => item.phase === "result")).toHaveLength(1);
      expect(facts.every((item) => item.realmId === attempt.realmId)).toBe(true);
    }
  }, 30000);

  it("SC-s7au preserves the credential failure that exhausts the sign-in budget", async () => {
    const client = oauth(server.app, server.platform);
    const email = random() + "@example.test";
    let { id } = await client.start();
    for (let attempt = 1; attempt <= 5; attempt++) {
      const failed = await client.step(id, "password/sign-in", { email, password: random() });
      expect(failed.json().error).toBe(attempt < 5 ? "invalid_grant" : "transaction_expired");
      id = failed.json().transaction_id;
    }
    const results = server.audit.filter(
      (event) => event.phase === "result" && event.action === "sign_in",
    );
    expect(results.map((event) => event.reasonCategory)).toEqual(
      Array(5).fill("invalid_credentials"),
    );
  }, 30000);

  it("SC-s7au an interrupted password step remains unknown with its original method", async () => {
    const client = oauth(server.app, server.platform);
    const attempt = await client.start();
    await interrupt(
      (event) => event.phase === "result" && event.action === "sign_in",
      async () => {
        const response = await client.step(attempt.id, "password/sign-in", {
          email: "interrupted@example.test",
          password: random(),
        });
        expect(response.statusCode).toBe(503);
      },
    );
    const started = server.audit.find(
      (item) => item.phase === "started" && item.action === "sign_in",
    )!;
    expect(started).toBeDefined();
    const persisted = await fixture.pool.query(
      "SELECT outcome, details FROM audit.iam_security_attempts WHERE instance_id=$1 AND attempt_id=$2",
      ["test", started.attemptId],
    );
    expect(persisted.rows).toEqual([
      { outcome: "unknown", details: { channel: "headless", method: "password" } },
    ]);
  });

  it("SC-s7sc records platform email throttling, missing delivery and a scoped refusal", async () => {
    const send = (operation: "request" | "confirm", token?: string) =>
      server.app.send({
        method: "POST",
        url: "/auth/platform/email/" + operation,
        headers: token ? { authorization: "Bearer " + token } : {},
        payload: operation === "request" ? { email: "delivery@example.test" } : { code: random() },
      });
    const limiter = jest.spyOn(server.kernel.applicationAuthRateLimiter, "assertPlatformEmail");
    try {
      await interrupt(
        () => true,
        async () => {
          expect((await send("request")).statusCode).toBe(503);
          expect(limiter).not.toHaveBeenCalled();
        },
      );
      limiter.mockRejectedValueOnce(new ApplicationAuthRateLimitError(429, 1, "slow_down"));
      expect((await send("request")).statusCode).toBe(429);
      limiter.mockRejectedValueOnce(
        new ApplicationAuthRateLimitError(503, 1, "temporarily_unavailable"),
      );
      expect((await send("confirm")).statusCode).toBe(503);
      expect((await send("request")).json().error).toBe("delivery_unavailable");
      const grant = await oauth(server.app, server.platform).signIn(
        "scope@example.test",
        random(),
        true,
        "openid profile",
      );
      expect((await send("confirm", grant.access_token)).statusCode).toBe(403);
      const email = server.audit.filter(
        (event) => event.phase === "result" && event.safeDiff.channel === "platform",
      );
      expect(email.map((event) => [event.action, event.reasonCategory])).toEqual([
        ["email_verification_resend", "rate_limited"],
        ["email_verify", "unavailable"],
        ["email_verification_resend", "delivery_unavailable"],
        ["email_verify", "insufficient_scope"],
      ]);
      expect(email.every((event) => event.realmId === server.realmId)).toBe(true);
      expect(email.at(-1)?.actorId).toMatch(/^[a-f0-9]{64}$/);
      expect(server.audit.some((event) => event.phase === "rejected")).toBe(false);
    } finally {
      limiter.mockRestore();
    }
  });

  it("SC-s7pc SC-s7ac keeps the old password and other sessions when Audit rejects an effect", async () => {
    const admin = oauth(server.app, server.platform);
    const email = "credential@example.test";
    const password = random();
    const next = random();
    const first = await admin.signIn(email, password, true);
    const second = await admin.signIn(email, password);
    const change = (currentPassword: string) =>
      admin.headless(
        "/account/password/change",
        { currentPassword, newPassword: next },
        second.access_token,
      );
    expect((await change(random())).statusCode).toBe(403);
    expect(
      server.audit.some(
        (event) =>
          event.action === "account_changed" && event.attemptId === server.audit.at(-1)?.attemptId,
      ),
    ).toBe(false);
    await interrupt(
      (event) => event.action === "sessions_closed",
      async () => {
        expect((await change(password)).statusCode).toBe(503);
      },
    );
    expect(
      (await admin.headless("/account/sessions", undefined, first.access_token)).statusCode,
    ).toBe(200);
    await admin.signIn(email, password);
    const refused = server.audit.filter(
      (event) =>
        event.phase === "result" &&
        event.action === "credentials_change" &&
        event.outcome === "failure",
    );
    expect(refused.map((event) => event.reasonCategory)).toEqual([
      "invalid_credentials",
      "unavailable",
    ]);
    const pending = server.audit.find(
      (event) => event.attemptId === refused[1]?.attemptId && event.action === "account_changed",
    );
    expect(pending?.outcome).toBe("pending");
    expect(await status(pending!.transaction!)).toBe("aborted");
  }, 30000);

  it("SC-s7ef consumes a session only with a receipt in the same IAM transaction", async () => {
    const runtime = await server.kernel.authRealms.resolve({ kind: "platform" });
    const { adapter, internalAdapter } = await runtime.auth.$context;
    const { user } = await runtime.auth.api.signUpEmail({
      body: { email: "consume@example.test", password: random(), name: "Consume" },
    });
    const session = await internalAdapter.createSession(user.id);
    const consume = () =>
      adapter.consumeOne({
        model: "session",
        where: [{ field: "id", value: session.id }],
      });
    const begin = () =>
      server.kernel.applicationAuthAudit.begin(runtime.realm, runtime.secretKeyVersion, {
        action: "credentials_change",
        channel: "headless",
      });
    const refused = await begin();
    await interrupt(
      (event) => event.action === "sessions_closed",
      async () => {
        await expect(refused.run(consume)).rejects.toThrow("Audit service unavailable");
      },
    );
    await expect(refused.finish(503)).rejects.toThrow("Unconfirmed security effect");
    expect((await internalAdapter.findSession(session.token))?.session.id).toBe(session.id);
    const accepted = await begin();
    await expect(accepted.run(consume)).resolves.toMatchObject({ id: session.id });
    await accepted.finish(200);
    expect(await internalAdapter.findSession(session.token)).toBeNull();
    const effects = server.audit.filter((event) => event.action === "sessions_closed");
    expect(effects).toHaveLength(1);
    expect(effects[0]).toMatchObject({ phase: "effect", outcome: "pending", affected: 1 });
    expect(await status(effects[0]!.transaction!)).toBe("committed");
  });

  it("SC-s7ef rolls back a provider update even when the proof endpoint catches the receipt error", async () => {
    const runtime = await server.kernel.authRealms.resolve({ kind: "platform" });
    const { adapter, internalAdapter } = await runtime.auth.$context;
    const { user } = await runtime.auth.api.signUpEmail({
      body: { email: "proof-receipt@example.test", password: random(), name: "Proof" },
    });
    const model = { model: "user", where: [{ field: "id", value: user.id }] };
    const update = () =>
      adapter.update({ ...model, update: { emailVerified: !user.emailVerified } });
    const begin = () =>
      server.kernel.applicationAuthAudit.begin(runtime.realm, runtime.secretKeyVersion, {
        action: "email_verify",
        channel: "headless",
      });
    const refused = await begin();
    await interrupt(
      (event) => event.action === "account_changed",
      async () => {
        await expect(
          refused.run(() =>
            runtime.auth.proofs.issue(async () => {
              // Simulate Better Auth converting a failed adapter call into a success response.
              await update().catch(() => undefined);
              return { success: true };
            }),
          ),
        ).rejects.toThrow("Missing Audit receipt");
      },
    );
    await expect(refused.finish(503)).rejects.toThrow("Unconfirmed security effect");
    expect((await internalAdapter.findUserById(user.id))?.emailVerified).toBe(user.emailVerified);
    const accepted = await begin();
    await accepted.run(async () => {
      await update();
      await update();
      await adapter.delete(model);
    });
    await accepted.finish(200);
    expect(await internalAdapter.findUserById(user.id)).toBeNull();
    // Exactly one change and one deletion. The second verification is a no-op.
    const effects = server.audit.filter((event) => event.action === "account_changed");
    expect(effects).toHaveLength(2);
    expect(await Promise.all(effects.map((event) => status(event.transaction!)))).toEqual([
      "committed",
      "committed",
    ]);
  });

  it("SC-s7tx rolls back a refresh and records its refusal after rollback", async () => {
    const admin = oauth(server.app, server.platform);
    const tokens = await admin.signIn("refresh@example.test", random(), true);
    await interrupt(
      (event) => event.action === "grant_refreshed",
      async () => {
        const response = await admin.refresh(tokens.refresh_token);
        expect(response.statusCode).toBe(503);
        expect(response.json()).not.toHaveProperty("access_token");
      },
    );
    const refused = server.audit.filter(
      (event) =>
        event.action === "oauth_refresh" &&
        event.phase === "result" &&
        event.reasonCategory === "unavailable",
    );
    expect(refused).toHaveLength(1);
    expect(
      server.audit.some(
        (event) => event.attemptId === refused[0]!.attemptId && event.phase === "effect",
      ),
    ).toBe(false);
    // The failed transaction did not consume the predecessor.
    const response = await admin.refresh(tokens.refresh_token);
    expect(response.statusCode).toBe(200);
    const effects = server.audit.filter((event) => event.action === "grant_refreshed");
    expect(effects).toHaveLength(1);
    expect(await status(effects[0]!.transaction!)).toBe("committed");
  });

  it("SC-s7rv stops new grants but can still revoke an existing refresh family", async () => {
    const admin = oauth(server.app, server.platform);
    const tokens = await admin.signIn("revoke@example.test", random(), true);
    await interrupt(
      () => true,
      async () => {
        const failed = await admin.refresh(tokens.refresh_token);
        expect(failed.statusCode).toBe(503);
        const revoked = await admin.protocol("revoke", { token: tokens.refresh_token });
        expect(revoked.statusCode).toBe(200);
      },
    );
    expect((await admin.refresh(tokens.refresh_token)).json().error).toBe("invalid_grant");
  });

  it("SC-s7rv keeps authorization on emergency session revocation and reports missing receipts", async () => {
    const admin = oauth(server.app, server.platform);
    const email = "restrict@example.test";
    const password = random();
    const older = await admin.signIn(email, password, true);
    const current = await admin.signIn(email, password);
    const revokeOthers = (token: string) =>
      admin.headless("/account/sessions/revoke-others", {}, token);
    const log = jest.spyOn(consoleLogger, "error").mockImplementation(() => {});
    try {
      await interrupt(
        () => true,
        async () => {
          expect((await revokeOthers(random())).statusCode).toBe(401);
          const revoked = await revokeOthers(current.access_token);
          expect(revoked.json()).toMatchObject({ status: "revoked", revoked: 1 });
        },
      );
      await interrupt(
        (event) => event.phase === "result",
        async () => {
          const response = await admin.headless("/logout", {
            refresh_token: current.refresh_token,
          });
          expect(response.json()).toEqual({ status: "logged_out" });
        },
      );
      for (const action of ["sessions_revoke", "logout"]) {
        expect(log).toHaveBeenCalledWith(
          expect.objectContaining({
            action,
            attemptId: expect.any(String),
            status: 200,
            affected: 1,
          }),
          expect.stringContaining("Reconcile"),
        );
      }
      for (const token of [older.refresh_token, current.refresh_token, current.access_token]) {
        expect(JSON.stringify(log.mock.calls)).not.toContain(token);
      }
    } finally {
      log.mockRestore();
    }
    for (const { refresh_token } of [older, current]) {
      expect((await admin.refresh(refresh_token)).json().error).toBe("invalid_grant");
    }
  });

  it("SC-s7uk withholds credentials on lost completion without repeating a committed issuance", async () => {
    const admin = oauth(server.app, server.platform);
    const tokens = await admin.signIn("unknown@example.test", random(), true);
    await interrupt(
      (event) => event.phase === "result" && event.action === "oauth_refresh",
      async () => {
        const response = await admin.refresh(tokens.refresh_token);
        expect(response.statusCode).toBe(503);
        expect(response.json()).toEqual({ error: "temporarily_unavailable" });
        expect(response.headers["set-cookie"]).toBeUndefined();
      },
    );
    const effect = server.audit.filter((event) => event.action === "grant_refreshed").at(-1)!;
    const related = server.audit.filter((event) => event.attemptId === effect.attemptId);
    expect(related.some((event) => event.phase === "started")).toBe(true);
    expect(related.some((event) => event.phase === "result")).toBe(false);
    expect(await status(effect.transaction!)).toBe("committed");
  });
});
