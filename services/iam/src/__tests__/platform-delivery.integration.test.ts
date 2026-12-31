import { epochMicroseconds, fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { eq } from "drizzle-orm";
import { authUser } from "../repositories/models/auth.js";
import { decodeJwt } from "jose";
import type { Logger, ServiceBroker } from "@zaytra/service-runtime";
import {
  PlatformDeliveryAdapter,
  platformEmail,
  PlatformMailRejected,
} from "../infrastructure/notifications/PlatformDeliveryAdapter.js";
import type { ApplicationDeliveryAdapter } from "../infrastructure/notifications/ApplicationDeliveryAdapter.js";
import { DurableAuthDelivery } from "../services/DurableAuthDelivery.js";
import type { DeliveryAttempt } from "../workflows/auth-delivery/dto/DeliveryAttempt.js";
import { PlatformEmailVerification } from "../services/PlatformEmailVerification.js";
import { iamTransactions } from "../infrastructure/db/database.js";
import { testKeyring } from "./support/realmFactory.js";
import { testSmtp } from "./support/smtp.js";
import { realmDatabase, type RealmDatabase } from "./support/realmDatabase.js";
import { browser, oauth, random, realmHttp, type AuthServer } from "./support/realmHttp.js";

const url = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
jest.setTimeout(30000);

describe("Platform email configuration", () => {
  const remote = {
    IAM_PLATFORM_SMTP_URL: "smtps://mail.example.test",
    IAM_PLATFORM_EMAIL_FROM: "mail@example.test",
  };
  const message = {
    reference: random(),
    purpose: "verify" as const,
    recipient: "recipient@example.test",
    expiresAt: fromEpochMilliseconds(Date.now() + 900000),
    secret: random(),
    locale: "en",
  };
  it("rejects mixed public and private DNS answers before contacting any server", async () => {
    const connect = jest.fn(() => {
      throw new Error("Unreachable");
    });
    const adapter = PlatformDeliveryAdapter.fromEnvironment(remote, false, {
      resolve: async () => ["8.8.8.8", "10.0.0.1"],
      connect,
    })!;
    await expect(adapter.assertReady()).rejects.toThrow("Mandatory system SMTP is unavailable");
    await expect(adapter.send(message)).rejects.toBeInstanceOf(PlatformMailRejected);
    expect(connect).not.toHaveBeenCalled();
  });

  it("pins each allowed address with the configured TLS name and only falls back before submission", async () => {
    const addresses = ["2606:4700:4700::1111", "8.8.8.8"];
    const opened: string[] = [];
    const close = jest.fn();
    let command = "CONN";
    const adapter = PlatformDeliveryAdapter.fromEnvironment(remote, false, {
      resolve: async () => addresses,
      connect: ({ host, tls }) => {
        expect(tls).toMatchObject({ servername: "mail.example.test", rejectUnauthorized: true });
        opened.push(host!);
        const attempt = async () => {
          if (host === addresses[0]) {
            throw Object.assign(new Error("Transport error"), {
              code: command === "CONN" ? "ENETUNREACH" : "ETIMEDOUT",
              command,
            });
          }
          return { accepted: [message.recipient] };
        };
        return { verify: attempt, sendMail: attempt, close };
      },
    })!;
    await adapter.assertReady();
    await adapter.send(message);
    command = "DATA";
    await expect(adapter.send(message)).rejects.toThrow("temporarily unavailable");
    expect(opened).toEqual([...addresses, ...addresses, addresses[0]]);
    expect(close).toHaveBeenCalledTimes(5);
  });

  it("fails readiness on an unavailable local server and falls back for an invalid locale", async () => {
    const smtp = await testSmtp();
    const adapter = PlatformDeliveryAdapter.fromEnvironment(smtp.env, true)!;
    await smtp.close();
    await expect(adapter.assertReady()).rejects.toThrow("Mandatory system SMTP is unavailable");
    expect(platformEmail({ ...message, locale: "invalid_locale!" })).toEqual(
      platformEmail(message),
    );
    expect(
      PlatformDeliveryAdapter.fromEnvironment({ IAM_PLATFORM_EMAIL_NAME: "Example" }, false),
    ).toBeUndefined();
  });

  it("allows local installations without SMTP and fails closed for mandatory verification", () => {
    expect(PlatformDeliveryAdapter.fromEnvironment({}, true)).toBeUndefined();
    expect(() => new PlatformEmailVerification({} as never, true)).toThrow("requires system SMTP");
    const valid = {
      IAM_PLATFORM_SMTP_URL: "smtp://127.0.0.1:1025",
      IAM_PLATFORM_EMAIL_FROM: "iam@example.test",
      IAM_LOCAL_MAILPIT: "true",
    };
    expect(() => PlatformDeliveryAdapter.fromEnvironment(valid, false)).toThrow(
      "Invalid system SMTP",
    );
    expect(() =>
      PlatformDeliveryAdapter.fromEnvironment({ ...valid, IAM_LOCAL_MAILPIT: "false" }, true),
    ).toThrow("Invalid system SMTP");
    expect(() =>
      PlatformDeliveryAdapter.fromEnvironment(
        { ...valid, IAM_PLATFORM_EMAIL_NAME: "Example\r\ninvalid" },
        true,
      ),
    ).toThrow("Invalid system SMTP");
    expect(() =>
      PlatformDeliveryAdapter.fromEnvironment(
        { ...valid, IAM_PLATFORM_SMTP_URL: "smtp://outside.example:25" },
        true,
      ),
    ).toThrow("Invalid system SMTP");
  });
});

integration("Platform mail before the first organization", () => {
  let fixture: RealmDatabase,
    server: AuthServer,
    delivery: DurableAuthDelivery,
    adapter: PlatformDeliveryAdapter;
  let smtp: Awaited<ReturnType<typeof testSmtp>>;
  const keyring = testKeyring();
  const records: unknown[] = [];
  const logger = { warn: (...input: unknown[]) => records.push(input) } as unknown as Logger;
  const forbidden = new Proxy(
    {},
    {
      get() {
        throw new Error("Platform cannot depend on Apps");
      },
    },
  ) as ApplicationDeliveryAdapter;
  const email = "first@example.test",
    password = random();
  const scheduler = () =>
    new DurableAuthDelivery(fixture.second, keyring, adapter, forbidden, logger);
  beforeAll(async () => {
    fixture = await realmDatabase(url!);
    smtp = await testSmtp();
    adapter = PlatformDeliveryAdapter.fromEnvironment(smtp.env, true)!;
    await adapter.assertReady();
    delivery = new DurableAuthDelivery(fixture.db, keyring, adapter, forbidden, logger);
    server = await realmHttp(fixture, { required: true, delivery, keyring });
  });
  afterAll(async () => {
    await server?.close();
    await smtp?.close();
    await fixture?.close();
  });

  async function snapshot() {
    return (
      await fixture.pool.query(
        "SELECT d.*,v.identifier,v.value FROM iam.auth_delivery d JOIN iam.auth_verification v ON v.id=d.verification_id",
      )
    ).rows;
  }
  async function dispatch(fail = false) {
    const inputs: DeliveryAttempt[] = [];
    const instance = scheduler();
    await instance.dispatch({
      startWorkflow: async (name: string, input: DeliveryAttempt, key: unknown) => {
        records.push({ name, input, key });
        inputs.push(input);
        if (fail) {
          throw new Error("Simulated interruption");
        }
      },
    } as unknown as ServiceBroker);
    expect(inputs).toHaveLength(1);
    expect(Object.keys(inputs[0]).toSorted()).toEqual(["attempt", "id"]);
    if (fail) {
      return;
    }
    const outcome = await instance.send(inputs[0]);
    records.push({ outcome });
    await instance.record(inputs[0], outcome);
    return outcome;
  }
  async function due() {
    await fixture.pool.query("UPDATE iam.auth_delivery SET next_attempt_at=now()");
  }
  function link() {
    const match = smtp.mail.at(-1)?.text.match(/https?:\/\/\S+/u);
    if (!match) {
      throw new Error("No delivered one-time link");
    }
    return new URL(match[0]);
  }
  async function register(address: string) {
    const api = oauth(server.app, server.platform);
    const start = await api.start();
    const response = await api.step(start.id, "password/sign-up", {
      email: address,
      password,
      verify_uri: new URL("/verify", server.platform.redirect).href,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "verification_required", method: "link" });
    expect((await snapshot()).length).toBe(1);
  }
  async function verified(address: string) {
    await register(address);
    expect(await dispatch()).toBe("sent");
    const confirmation = await browser(server.app, server.platform).visit(link().toString());
    expect(confirmation.statusCode).toBe(303);
    return oauth(server.app, server.platform).signIn(address, password);
  }
  it("SC-8qd2 resumes a committed verification after a failed workflow start and lost SMTP reply with one ticket and Message-ID", async () => {
    await register(email);
    const pending = await snapshot();
    expect(pending[0].project_id).toBeNull();
    expect(pending[0].purpose).toBe("verify");
    expect(smtp.mail).toHaveLength(0);
    expect((await fixture.pool.query("SELECT id FROM iam.organization")).rowCount).toBe(0);
    expect((await fixture.pool.query("SELECT id FROM iam.auth_session")).rowCount).toBe(0);
    await dispatch(true);
    const [lease] = await snapshot();
    expect(Number(epochMicroseconds(lease.next_attempt_at) / 1000n)).toBeGreaterThan(
      Date.now() + 50_000,
    );
    expect(lease.attempts).toBe(1);
    await due();
    smtp.failOnce();
    expect(await dispatch()).toBe("retry");
    const first = link();
    expect((await snapshot())[0].id).toBe(pending[0].id);
    await due();
    expect(await dispatch()).toBe("sent");
    expect(smtp.mail).toHaveLength(2);
    expect(smtp.mail[0].id).toBeTruthy();
    expect(smtp.mail[0].id === smtp.mail[1].id).toBe(true);
    expect(smtp.mail[0].recipient).toContain(email);
    expect(first.href === link().href).toBe(true);
    expect(first.pathname).toBe("/auth/platform/headless/v1/email-verification/link");
    const token = first.searchParams.get("token")!;
    expect(Boolean(token)).toBe(true);
    expect(JSON.stringify([pending, records, server.audit]).includes(token)).toBe(false);
    expect(await snapshot()).toHaveLength(0);
    const browserSession = browser(server.app, server.platform);
    const emptyRef = new URL(first);
    emptyRef.searchParams.set("ref", "");
    expect((await browserSession.visit(emptyRef.href)).statusCode).toBe(400);
    const confirmations = await Promise.all([
      browserSession.visit(first.href),
      browserSession.visit(first.href),
    ]);
    expect(confirmations.map((response) => response.statusCode)).toEqual([303, 303]);
    expect(
      confirmations.filter((response) =>
        new URL(response.headers.location!).searchParams.has("error"),
      ),
    ).toHaveLength(1);
  });

  it("cancels the proof on the first permanent SMTP rejection", async () => {
    await register("rejected@example.test");
    const [{ verification_id }] = await snapshot();
    smtp.rejectOnce();
    expect(await dispatch()).toBe("cancelled");
    expect(await snapshot()).toHaveLength(0);
    expect(
      (
        await fixture.pool.query("SELECT id FROM iam.auth_verification WHERE id=$1", [
          verification_id,
        ])
      ).rowCount,
    ).toBe(0);
  });

  it("normalizes the verification address before sealing the same recipient", async () => {
    const email = "normalize@example.test";
    await register(email);
    const manager = iamTransactions(fixture.db);
    const repo = new PlatformEmailVerification(fixture.db, true, delivery);
    await manager.run(async () => {
      const tx = manager.getConnection();
      const [user] = await tx
        .select()
        .from(authUser)
        .where(eq(authUser.email, email))
        .for("update");
      await repo.prepare(tx, user, "  " + email.toUpperCase() + "  ");
    });
    expect(await dispatch()).toBe("sent");
    expect(smtp.mail.at(-1)?.recipient).toContain(email);
  });

  it("SC-8qs7 invalidates the first recovery link when a new one is issued", async () => {
    const address = "second-reset@example.test";
    await verified(address);
    const api = oauth(server.app, server.platform);
    const reset = async (path: string) => {
      const tx = await api.start();
      const requested = await api.step(tx.id, "password/forgot", {
        email: address,
        reset_uri: new URL(path, server.platform.redirect).href,
      });
      expect(requested.json().status).toBe("reset_link_sent");
      expect(await dispatch()).toBe("sent");
      return link();
    };
    const original = await reset("/first");
    const first = original.searchParams.get("token")!;
    const replacement = await reset("/second");
    const second = replacement.searchParams.get("token")!;
    const visit = async (url: URL) => {
      const result = await browser(server.app, server.platform).visit(url.href);
      expect(result.statusCode).toBe(303);
      return new URL(result.headers.location!).search;
    };
    const wrongDestination = new URL(original);
    wrongDestination.searchParams.set("token", second);
    for (const invalid of [original, wrongDestination]) {
      expect((await visit(invalid)) === "?error=invalid_token").toBe(true);
    }
    // A mail preview must not consume the link before the user opens it.
    for (let visitNumber = 0; visitNumber < 2; visitNumber++) {
      expect((await visit(replacement)) === "?token=" + second).toBe(true);
    }
    expect(first === second).toBe(false);
    expect(
      (await api.headless("/password/reset", { token: first, password: random() })).statusCode,
    ).toBe(400);
    expect(
      (await api.headless("/password/reset", { token: second, password: random() })).statusCode,
    ).toBe(200);
    expect((await visit(replacement)) === "?error=invalid_token").toBe(true);
  });

  it("SC-a5p5 redirects an expired reset link without forwarding the token", async () => {
    const email = "expired-reset@example.test";
    await verified(email);
    const api = oauth(server.app, server.platform);
    const tx = await api.start();
    await api.step(tx.id, "password/forgot", {
      email,
      reset_uri: new URL("/reset", server.platform.redirect).href,
    });
    expect(await dispatch()).toBe("sent");
    const sent = link();
    const expired = await fixture.pool.query(
      "UPDATE iam.auth_verification SET expires_at=now() - interval '1 minute' WHERE purpose='recovery' AND address=$1",
      [email],
    );
    expect(expired.rowCount).toBe(1);
    const result = await browser(server.app, server.platform).visit(sent.href);
    expect(result.statusCode).toBe(303);
    expect(new URL(result.headers.location!).search === "?error=invalid_token").toBe(true);
  });

  it("sends a login code and a reset link via SMTP, conceals unknown addresses and atomically closes all sessions on reset", async () => {
    const api = oauth(server.app, server.platform);
    const original = await verified("recovery@example.test");
    const address = "recovery@example.test";
    const tx = await api.start();
    const sent = await api.step(tx.id, "email-otp/send", { email: address });
    expect(sent.json().status).toBe("otp_sent");
    const queued = await snapshot();
    expect(await dispatch()).toBe("sent");
    const otp = smtp.mail.at(-1)?.text.match(/\b\d{6}\b/u)?.[0];
    expect(Boolean(otp)).toBe(true);
    expect(queued[0].value.includes(otp)).toBe(false);
    expect(JSON.stringify([server.audit, records]).includes(otp!)).toBe(false);
    const signed = await api.step(sent.json().transaction_id, "email-otp/verify", {
      email: address,
      otp,
    });
    expect(signed.json().status).toBe("completed");
    const other = await api.tokens(signed.json().code, tx.verifier);
    const confirm_uri = new URL("/confirm", server.platform.redirect).href;
    const pending = await api.headless(
      "/account/email/change",
      { newEmail: "pending@example.test", currentPassword: password, confirm_uri },
      other.access_token,
    );
    expect(pending.json().status).toBe("verification_required");
    expect(await dispatch()).toBe("sent");
    const ticket = link().searchParams.get("ticket");
    for (const recipient of ["missing@example.test", address]) {
      const current = await api.start();
      const forgot = await api.step(current.id, "password/forgot", {
        email: recipient,
        reset_uri: new URL("/reset", server.platform.redirect).href,
      });
      expect(forgot.statusCode).toBe(200);
      expect(forgot.json().status).toBe("reset_link_sent");
      expect(await snapshot()).toHaveLength(recipient === address ? 1 : 0);
    }
    const before = await snapshot();
    expect(await dispatch()).toBe("sent");
    const sentLink = link();
    const token = sentLink.searchParams.get("token")!;
    expect(JSON.stringify([before, records, server.audit]).includes(token)).toBe(false);
    const forged = new URL(sentLink);
    forged.searchParams.set("ref", "invalid");
    expect((await browser(server.app, server.platform).visit(forged.href)).statusCode).toBe(400);
    const redirect = await browser(server.app, server.platform).visit(sentLink.href);
    expect(redirect.statusCode).toBe(303);
    expect(new URL(redirect.headers.location!).searchParams.get("token") === token).toBe(true);
    const body = { token, password: random() };
    expect((await api.headless("/password/reset", body)).statusCode).toBe(200);
    expect((await api.headless("/password/reset", body)).statusCode).toBe(400);
    for (const grant of [original, other]) {
      expect(
        (await api.headless("/account/sessions", undefined, grant.access_token)).statusCode,
      ).toBe(401);
      expect((await api.refresh(grant.refresh_token)).statusCode).toBe(400);
    }
    const current = await api.signIn(address, body.password);
    expect(
      (await api.headless("/account/email/confirm", { ticket }, current.access_token)).statusCode,
    ).toBe(400);
    expect(
      (
        await fixture.pool.query("SELECT pending_email FROM iam.auth_user WHERE email=$1", [
          address,
        ])
      ).rows[0].pending_email,
    ).toBeNull();
  });

  it("rejects missing and unregistered confirmation pages without writing a pending address", async () => {
    const api = oauth(server.app, server.platform);
    const current = await verified("confirm-uri@example.test");
    const valid = new URL("/confirm", server.platform.redirect);
    const withUser = new URL(valid);
    withUser.username = "user";
    for (const confirm_uri of [
      undefined,
      "https://other.example.test/confirm",
      valid.href + "?next=1",
      valid.href + "#fragment",
      withUser.href,
    ]) {
      const change = await api.headless(
        "/account/email/change",
        { newEmail: "alternate@example.test", currentPassword: password, confirm_uri },
        current.access_token,
      );
      expect(change.statusCode).toBe(400);
      expect(change.json().error).toBe("invalid_request");
    }
    expect(await snapshot()).toHaveLength(0);
    expect(
      (
        await fixture.pool.query("SELECT pending_email FROM iam.auth_user WHERE id=$1", [
          decodeJwt(current.access_token).sub,
        ])
      ).rows,
    ).toEqual([{ pending_email: null }]);
  });

  it("binds email changes to the first sid and client, handles cancellation, rotation and a conflicting address", async () => {
    const address = "change@example.test";
    const api = oauth(server.app, server.platform);
    const current = await verified(address);
    const other = await api.signIn(address, password);
    const run = (path: string, body: object, token = current.access_token) =>
      api.headless("/account/email/" + path, body, token);
    const begin = async (newEmail: string) => {
      const result = await run("change", {
        currentPassword: password,
        newEmail,
        confirm_uri: new URL("/confirm", server.platform.redirect).href,
      });
      expect(result.json().status).toBe("verification_required");
      expect(await dispatch()).toBe("sent");
      return link().searchParams.get("ticket")!;
    };
    const first = await begin("typo@example.test");
    expect((await run("cancel", {})).json().status).toBe("cancelled");
    expect((await run("confirm", { ticket: first })).statusCode).toBe(400);
    const previous = await begin("replaced@example.test");
    const ticket = await begin("reserved@example.test");
    expect((await run("confirm", { ticket: previous })).statusCode).toBe(400);
    expect((await run("confirm", { ticket }, other.access_token)).statusCode).toBe(400);
    await verified("reserved@example.test");
    expect((await run("confirm", { ticket })).statusCode).toBe(409);
    const sub = decodeJwt(current.access_token).sub;
    const identity = async () =>
      (
        await fixture.pool.query(
          "SELECT email,pending_email,email_verified FROM iam.auth_user WHERE id=$1",
          [sub],
        )
      ).rows[0];
    expect((await identity()).email).toBe(address);
    const valid = await begin("confirmed@example.test");
    const result = await Promise.all([
      run("confirm", { ticket: valid }),
      run("confirm", { ticket: valid }),
    ]);
    expect(result.map((r) => r.statusCode).toSorted()).toEqual([200, 400]);
    expect(await identity()).toEqual({
      email: "confirmed@example.test",
      pending_email: null,
      email_verified: true,
    });
    expect((await api.refresh(other.refresh_token)).statusCode).toBe(400);
    expect((await api.refresh(current.refresh_token)).statusCode).toBe(200);
  });

  it("SC-8qd1 skips an acknowledged final lease during cleanup and ignores a late completion", async () => {
    await register("last-attempt@example.test");
    const [{ id, verification_id: proofId }] = await snapshot();
    await fixture.pool.query(
      "UPDATE iam.auth_delivery SET attempts=4,next_attempt_at=now()-interval '1 second' WHERE id=$1",
      [id],
    );
    await dispatch(true);
    const [lease] = await snapshot();
    expect(lease.attempts).toBe(5);
    expect(Number(epochMicroseconds(lease.next_attempt_at) / 1000n)).toBeGreaterThan(
      Date.now() + 50000,
    );
    const stale = { id, attempt: 4 };
    expect(await delivery.send(stale)).toBe("cancelled");
    for (const outcome of ["cancelled", "retry", "sent"] as const) {
      await delivery.record(stale, outcome);
      expect(await snapshot()).toEqual([lease]);
    }
    await scheduler().expire();
    expect(await delivery.send({ id, attempt: 5 })).toBe("sent");
    await due();
    const acknowledgement = await fixture.pool.connect();
    try {
      await acknowledgement.query("BEGIN");
      // The terminal step has deleted the envelope but has not committed yet.
      await acknowledgement.query("DELETE FROM iam.auth_delivery WHERE id=$1", [id]);
      await scheduler().expire();
      await acknowledgement.query("COMMIT");
    } finally {
      await acknowledgement.query("ROLLBACK");
      acknowledgement.release();
    }
    await scheduler().expire();
    expect(
      (await fixture.pool.query("SELECT id FROM iam.auth_verification WHERE id=$1", [proofId]))
        .rowCount,
    ).toBe(1);
    expect((await browser(server.app, server.platform).visit(link().href)).statusCode).toBe(303);
  });

  it("SC-8qd4 cancels an undelivered change when the next retry would miss the deadline", async () => {
    const address = "retry-deadline@example.test";
    const user = await verified(address);
    const response = await oauth(server.app, server.platform).headless(
      "/account/email/change",
      {
        newEmail: "after-deadline@example.test",
        currentPassword: password,
        confirm_uri: new URL("/confirm", server.platform.redirect).href,
      },
      user.access_token,
    );
    expect(response.statusCode).toBe(200);
    const [{ id, expires_at: deadline, verification_id: proofId }] = await snapshot();
    await fixture.pool.query("UPDATE iam.auth_delivery SET attempts=1 WHERE id=$1", [id]);
    const now = jest
      .spyOn(Date, "now")
      .mockReturnValue(Number(epochMicroseconds(deadline) / 1000n) - 1000);
    try {
      await delivery.record({ id, attempt: 1 }, "retry");
    } finally {
      now.mockRestore();
    }
    expect(await snapshot()).toHaveLength(0);
    expect(
      (await fixture.pool.query("SELECT id FROM iam.auth_verification WHERE id=$1", [proofId]))
        .rowCount,
    ).toBe(0);
    expect(
      (
        await fixture.pool.query("SELECT pending_email FROM iam.auth_user WHERE email=$1", [
          address,
        ])
      ).rows,
    ).toEqual([{ pending_email: null }]);
  });

  it("rolls back both ticket and outbox, recovers a dead lease and deletes expired content before sending", async () => {
    const start = smtp.mail.length;
    const address = "discard@example.test";
    const manager = iamTransactions(fixture.db);
    const user = await verified(address);
    const { sub } = decodeJwt(user.access_token);
    const repo = new PlatformEmailVerification(fixture.db, true, delivery);
    await expect(
      manager.run(async () => {
        const tx = manager.getConnection();
        const [identity] = await tx
          .select()
          .from(authUser)
          .where(eq(authUser.id, String(sub)))
          .for("update");
        await repo.prepare(tx, identity, identity.email);
        expect(await snapshot()).toHaveLength(0);
        throw new Error("Simulated rollback");
      }),
    ).rejects.toThrow("Simulated rollback");
    expect(await snapshot()).toHaveLength(0);
    const api = oauth(server.app, server.platform);
    const change = async () =>
      api.headless(
        "/account/email/change",
        {
          newEmail: "later@example.test",
          currentPassword: password,
          confirm_uri: new URL("/confirm", server.platform.redirect).href,
        },
        user.access_token,
      );
    expect((await change()).statusCode).toBe(200);
    await fixture.pool.query(
      "UPDATE iam.auth_delivery SET attempts=1,next_attempt_at=now()-interval '1 minute'",
    );
    expect(await dispatch()).toBe("sent");
    expect((await change()).statusCode).toBe(200);
    await fixture.pool.query(
      "UPDATE iam.auth_verification SET expires_at=now()-interval '1 second' WHERE user_id=$1 AND purpose='change'",
      [sub],
    );
    await delivery.expire();
    expect(await snapshot()).toHaveLength(0);
    expect(
      (await fixture.pool.query("SELECT email,pending_email FROM iam.auth_user WHERE id=$1", [sub]))
        .rows[0],
    ).toEqual({ email: address, pending_email: null });
    expect(smtp.mail.length - start).toBe(2);
  });
});
