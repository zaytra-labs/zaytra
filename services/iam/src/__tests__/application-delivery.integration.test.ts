import { randomUUID, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { compactDecrypt, decodeJwt, exportJWK, generateKeyPair } from "jose";
import type { Notifications } from "@zaytra/broker-contracts";
import type { Logger, ServiceBroker } from "@zaytra/service-runtime";
import { ApplicationDeliveryAdapter } from "../infrastructure/notifications/ApplicationDeliveryAdapter.js";
import { iamTransactions } from "../infrastructure/db/database.js";
import {
  IAM_NOTIFICATION_DEFINITIONS,
  NOTIFICATIONS_EMAIL_TEMPLATE_IDS,
} from "../notifications/definitions.js";
import { BrokerApplicationAuthAuditAdapter } from "../infrastructure/audit/BrokerApplicationAuthAuditAdapter.js";
import { ApplicationAuthAdminMutationRepository } from "../repositories/ApplicationAuthAdminMutationRepository.js";
import { ApplicationAuthAdminManagementService } from "../services/ApplicationAuthAdminManagementService.js";
import { ApplicationRepository } from "../repositories/ApplicationRepository.js";
import { ProjectRepository } from "../repositories/project/ProjectRepository.js";
import { ApplicationAuthConfigurationRepository } from "../repositories/ApplicationAuthConfigurationRepository.js";
import type { Repository } from "../repositories/Repository.js";
import { ApplicationAuthLiveStateInvalidationBus } from "../events/application-auth/index.js";
import { DurableAuthDelivery } from "../services/DurableAuthDelivery.js";
import type { DeliveryAttempt } from "../workflows/auth-delivery/dto/DeliveryAttempt.js";
import {
  ApplicationAuthKeyring,
  EnvironmentApplicationAuthRootKeyProvider,
  authPayloadContext,
} from "../services/ApplicationAuthKeyring.js";
import { realmDatabase, type RealmDatabase } from "./support/realmDatabase.js";
import {
  browser,
  oauth,
  random,
  realmHttp,
  type AuthServer,
  type Client,
} from "./support/realmHttp.js";

const url = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
jest.setTimeout(30000);

integration("Application delivery through the active project only", () => {
  let server: AuthServer, fixture: RealmDatabase, delivery: DurableAuthDelivery, client: Client;
  let projectId: string;
  let emailAvailable = true;
  let smsAvailable = true;
  let configurations: ApplicationAuthConfigurationRepository;
  const targetKey = randomBytes(32);
  const keyring = new ApplicationAuthKeyring(
    new EnvironmentApplicationAuthRootKeyProvider({
      activeVersion: 1,
      keys: new Map([
        [1, randomBytes(32)],
        [2, targetKey],
      ]),
    }),
  );
  const records: unknown[] = [];
  const notifications: Notifications.EnqueueNotificationParams[] = [];
  const installationId = randomUUID();
  const logger = { warn: (...args: unknown[]) => records.push(args) } as unknown as Logger;
  const broker = {
    call: async (action: string, params: Notifications.EnqueueNotificationParams) => {
      records.push({ action, params });
      if (action === "apps.listCapabilityRoutes") {
        return { routes: [{ installationId }] };
      }
      if (action === "apps.executeCapability") {
        return {
          data: {
            channels: [...(emailAvailable ? ["EMAIL"] : []), ...(smsAvailable ? ["SMS"] : [])],
          },
        };
      }
      if (action === "notifications.enqueue") {
        notifications.push(params);
        return { accepted: true, workflowId: randomUUID() };
      }
      throw new Error("Unexpected broker call");
    },
  } as unknown as ServiceBroker;
  beforeAll(async () => {
    fixture = await realmDatabase(url!);
    const { db } = fixture;
    const manager = iamTransactions(db);
    configurations = new ApplicationAuthConfigurationRepository(
      db,
      manager,
      keyring,
      new ApplicationAuthLiveStateInvalidationBus(),
    );
    const repository = {
      application: new ApplicationRepository(db, manager),
      project: new ProjectRepository(db, manager),
      applicationAuthConfiguration: configurations,
    } as unknown as Repository;
    delivery = new DurableAuthDelivery(
      db,
      keyring,
      undefined,
      new ApplicationDeliveryAdapter(broker, () => repository),
      logger,
    );
    server = await realmHttp(fixture, { delivery, keyring });
    client = await server.provision();
    projectId = await addProject(client, "notify");
    await setSender(client, projectId);
    await enableCodes(client);
    await configurations.update(applicationId(client), { passwordResetEnabled: true });
  });
  const applicationId = (target: Client) => target.base.split("/").at(-1)!;
  async function addProject(target: Client, name: string): Promise<string> {
    const { rows } = await fixture.pool.query(
      `INSERT INTO iam.project(id,organization_id,name,display_name)
      SELECT uuidv7(),organization_id,$2,'Test sender' FROM iam.application WHERE id=$1 RETURNING id`,
      [applicationId(target), name],
    );
    return rows[0].id;
  }
  const setSender = (target: Client, senderIdentity: string) =>
    configurations.upsertDeliveryProfile(applicationId(target), {
      ...NOTIFICATIONS_EMAIL_TEMPLATE_IDS,
      transportProfile: "notifications",
      senderIdentity,
      updatedBy: "test",
    });
  const enableCodes = (target: Client) =>
    configurations.update(applicationId(target), {
      emailOtpSignInEnabled: true,
      emailOtpSignUpEnabled: true,
      phoneOtpSignUpEnabled: true,
      phoneOtpSignInEnabled: true,
    });
  afterAll(async () => {
    await server?.close();
    await fixture?.close();
  });

  it("SC-ia2c serves OAuth and logout and rejects unknown routes without resolving notification providers", async () => {
    const api = oauth(server.app, client);
    const grant = await api.signIn("protocol@example.test", random(), true);
    const before = records.length;
    for (const path of ["/jwks", "/oauth2/userinfo"]) {
      const response = await server.app.send({
        method: "GET",
        url: client.base + path,
        headers: path.endsWith("userinfo") ? { authorization: "Bearer " + grant.access_token } : {},
      });
      expect(response.statusCode).toBe(200);
    }
    const discovery = await server.app.send({
      method: "GET",
      url: "/.well-known/oauth-authorization-server" + client.base,
    });
    expect(discovery.statusCode).toBe(404);
    const endSession = await server.app.send({
      method: "GET",
      url: client.base + "/oauth2/end-session?id_token_hint=" + encodeURIComponent(grant.id_token),
    });
    expect(endSession.statusCode).toBe(404);
    expect(endSession.headers.location).toBeUndefined();
    const refreshed = await api.refresh(grant.refresh_token);
    expect(refreshed.statusCode).toBe(200);
    const rotated = refreshed.json();
    expect((await api.protocol("introspect", { token: rotated.access_token })).json().active).toBe(
      true,
    );
    expect((await api.protocol("revoke", { token: rotated.refresh_token })).statusCode).toBe(200);
    expect((await api.headless("/logout", { id_token_hint: grant.id_token })).json()).toEqual({
      status: "logged_out",
    });
    for (const [method, path] of [
      ["OPTIONS", "/login"],
      ["OPTIONS", "/headless/v1/logout"],
      ["GET", "/unknown"],
      ["POST", "/headless/v1/unknown"],
    ] as const) {
      expect((await server.app.send({ method, url: client.base + path })).statusCode).toBe(404);
    }
    expect(records.slice(before)).toEqual([]);
  });

  async function forward(sender = projectId) {
    const leases: DeliveryAttempt[] = [];
    const dispatch = () =>
      delivery.dispatch({
        startWorkflow: async (name: string, input: DeliveryAttempt, key: unknown) => {
          records.push({ name, input, key });
          leases.push(input);
        },
      } as unknown as ServiceBroker);
    await Promise.all([dispatch(), dispatch()]);
    expect(leases).toHaveLength(1);
    const outcome = await delivery.send(leases[0]);
    expect(outcome).toBe("forwarded");
    await delivery.record(leases[0], outcome);
    const message = notifications.at(-1)!;
    expect(message.protectedContent?.reference).toBe(leases[0].id);
    expect(message.projectId).toBe(sender);
    expect(message.idempotencyKey).toBe(leases[0].id);
    const recipient = message.recipients![0];
    const binding: Notifications.NotificationContentBinding = {
      ...message.protectedContent!,
      projectId: sender,
      deliveryId: randomUUID(),
      organizationId: message.organizationId,
      channel: message.channels![0],
      notificationKey: message.key,
      recipient: recipient.phone ?? recipient.email!,
    };
    const { publicKey, privateKey } = await generateKeyPair("ECDH-ES", { crv: "P-256" });
    const { x, y } = await exportJWK(publicKey);
    const request: Notifications.SealNotificationContent = {
      ...binding,
      installationId,
      publicKey: { kty: "EC", crv: "P-256", x: x!, y: y! },
    };
    expect(await delivery.seal(request)).toBeNull();
    expect(await delivery.bind({ ...binding, recipient: "other@example.test" })).toBe(false);
    // A failed binding cannot complete an unclaimed outbox or a competing delivery.
    await delivery.finish({ ...binding, delivered: false });
    expect(await delivery.bind(binding)).toBe(true);
    await delivery.finish({ ...binding, deliveryId: randomUUID(), delivered: false });
    await delivery.finish({ reference: binding.reference, projectId: sender, delivered: false });
    expect(await delivery.bind(binding)).toBe(true);
    expect(await delivery.bind({ ...binding, deliveryId: randomUUID() })).toBe(false);
    for (const patch of [
      { deliveryId: randomUUID() },
      { realmId: randomUUID() },
      { projectId: randomUUID() },
      { organizationId: randomUUID() },
      { applicationId: randomUUID() },
      { recipient: "mismatch" },
      { expiresAt: new Date().toISOString() },
    ]) {
      expect(await delivery.seal({ ...request, ...patch })).toBeNull();
    }
    const sealed = await delivery.seal(request);
    if (!sealed) {
      throw new Error("Provider could not open its delivery");
    }
    const opened = await compactDecrypt(sealed, privateKey);
    expect(opened.protectedHeader.kid).toBe(binding.deliveryId + ":" + installationId);
    const secret = new TextDecoder().decode(opened.plaintext);
    const plain = (
      await fixture.pool.query(
        `SELECT v.value,v.identifier,d.envelope FROM iam.auth_delivery d
      JOIN iam.auth_verification v ON v.id=d.verification_id WHERE d.id=$1`,
        [binding.reference],
      )
    ).rows[0];
    expect(plain.value.includes(secret)).toBe(false);
    expect(JSON.stringify([records, server.audit, plain, request, sealed]).includes(secret)).toBe(
      false,
    );
    const retry = await delivery.seal(request);
    expect(
      new TextDecoder().decode((await compactDecrypt(retry!, privateKey)).plaintext) === secret,
    ).toBe(true);
    expect(retry === sealed).toBe(false);
    return { request, secret, message };
  }
  it.each(["email", "phone"] as const)(
    "seals a live %s OTP to exactly the selected delivery and checks it through IAM",
    async (channel) => {
      const api = oauth(server.app, client);
      const start = await api.start();
      const phone = channel === "phone";
      const destination = phone ? { phoneNumber: "+12025550129" } : { email: "auth@example.test" };
      const sent = await api.step(start.id, channel + "-otp/send", destination);
      expect(sent.statusCode).toBe(200);
      expect(sent.json().status).toBe("otp_sent");
      const { request, secret } = await forward();
      expect(request.channel).toBe(phone ? "SMS" : "EMAIL");
      expect(/^\d{6}$/u.test(secret)).toBe(true);
      await delivery.finish({ ...request, delivered: true });
      expect(await delivery.seal(request)).toBeNull();
      const response = await api.step(sent.json().transaction_id, channel + "-otp/verify", {
        ...destination,
        [phone ? "code" : "otp"]: secret,
      });
      expect(response.json().status).toBe("completed");
      const tokens = await api.tokens(response.json().code, start.verifier);
      const list = await api.headless("/account/sessions", undefined, tokens.access_token);
      expect(list.json()).toMatchObject({ canChangePassword: false, canChangeEmail: false });
      expect(
        (
          await api.headless(
            "/account/email/change",
            { newEmail: "another@example.test", currentPassword: random() },
            tokens.access_token,
          )
        ).statusCode,
      ).toBe(403);
    },
  );
  /** Signs in from a new end-user address with a code that the SMS delivery carried. */
  async function phoneSignIn(
    phoneNumber: string,
    scope?: string,
    target = client,
    sender = projectId,
  ) {
    const api = oauth(server.app, target);
    const { id, verifier } = await api.start(scope);
    const sent = await api.step(id, "phone-otp/send", { phoneNumber });
    expect(sent.json().status).toBe("otp_sent");
    const { request, secret, message } = await forward(sender);
    expect(request.recipient).toBe(phoneNumber);
    await delivery.finish({ ...request, delivered: true });
    const verified = await api.step(sent.json().transaction_id, "phone-otp/verify", {
      phoneNumber,
      code: secret,
    });
    expect(verified.json().status).toBe("completed");
    return { api, secret, message, tokens: await api.tokens(verified.json().code, verifier) };
  }
  const userinfo = async (token: string, target = client) => {
    const response = await server.app.send({
      method: "GET",
      url: target.base + "/oauth2/userinfo",
      headers: { authorization: "Bearer " + token },
    });
    expect(response.statusCode).toBe(200);
    return response.json();
  };

  it("SC-k4hu SC-ia1a SC-p7o2 SC-s7ph signs a new phone up with a code sent only by SMS", async () => {
    const phoneNumber = "+12025550171";
    const id = applicationId(client);
    // A phone sign-up needs no email link even when the realm verifies its email addresses.
    await configurations.update(id, { emailVerificationRequired: true });
    const before = { audit: server.audit.length, messages: notifications.length };
    try {
      const { tokens, secret, message } = await phoneSignIn(phoneNumber);
      expect(notifications.slice(before.messages)).toEqual([message]);
      expect(message).toMatchObject({
        key: "iam.auth.login_code",
        channels: ["SMS"],
        recipients: [{ phone: phoneNumber }],
      });
      const template = IAM_NOTIFICATION_DEFINITIONS.find(
        ({ key }) => key === message.key,
      )!.templates.find(({ channel }) => channel === "SMS")!;
      expect(template.body).toContain("{{project.displayName}}");
      expect(template.body).toContain("{{authentication.reference}}");
      expect(message.data).toMatchObject({
        authentication: { reference: message.protectedContent!.reference },
      });
      const { rows } = await fixture.pool.query(
        "SELECT email,phone_number_verified FROM iam.auth_user WHERE phone_number=$1",
        [phoneNumber],
      );
      expect(rows).toEqual([{ email: expect.any(String), phone_number_verified: true }]);
      for (const claims of [
        await userinfo(tokens.access_token),
        decodeJwt(tokens.id_token),
        decodeJwt(tokens.access_token),
      ]) {
        expect(claims).not.toHaveProperty("email");
        expect(JSON.stringify(claims)).not.toContain(rows[0].email);
      }
      const events = server.audit.slice(before.audit);
      expect(events).toContainEqual(
        expect.objectContaining({
          action: "sign_in",
          outcome: "success",
          applicationId: id,
          safeDiff: expect.objectContaining({ method: "phone_otp" }),
        }),
      );
      const evidence = JSON.stringify(events);
      for (const value of [phoneNumber, phoneNumber.slice(1), rows[0].email, secret]) {
        expect(evidence.includes(value)).toBe(false);
      }
    } finally {
      await configurations.update(id, { emailVerificationRequired: false });
    }
  });

  it("SC-8qp4 offers no password to a phone-only user and creates no credential", async () => {
    const { api, tokens } = await phoneSignIn("+12025550172");
    const listed = await api.headless("/account/sessions", undefined, tokens.access_token);
    expect(listed.statusCode).toBe(200);
    expect(listed.json().canSetPassword).toBeFalsy();
    const refused = await api.headless(
      "/account/password/set",
      { newPassword: random() },
      tokens.access_token,
    );
    expect(refused.statusCode).toBe(400);
    expect(refused.json().error).toBe("invalid_request");
    const { rows } = await fixture.pool.query(
      "SELECT provider_id FROM iam.auth_account WHERE user_id=$1 AND provider_id='credential'",
      [decodeJwt(tokens.access_token).sub],
    );
    expect(rows).toEqual([]);
  });

  it("SC-k4h6 accepts only the latest transaction id after a code is sent", async () => {
    const api = oauth(server.app, client);
    const phoneNumber = "+12025550173";
    const { id } = await api.start();
    const sent = await api.step(id, "phone-otp/send", { phoneNumber });
    expect(sent.json().status).toBe("otp_sent");
    const next = sent.json().transaction_id;
    expect(next).not.toBe(id);
    const { request, secret } = await forward();
    await delivery.finish({ ...request, delivered: true });
    const stale = await api.step(id, "phone-otp/verify", { phoneNumber, code: secret });
    expect(stale.json().error).toBe("transaction_expired");
    const current = await api.step(next, "phone-otp/verify", { phoneNumber, code: secret });
    expect(current.json().status).toBe("completed");
  });

  it("SC-7zrg registers one phone independently in two applications", async () => {
    const phoneNumber = "+12025550174";
    const other = await server.provision();
    const sender = await addProject(other, "other-notify");
    await setSender(other, sender);
    await enableCodes(other);
    const { applicationAuthRateLimiter } = server.kernel;
    // The invitation budget of the platform realm is spent before either phone sign-in.
    const redeem = () =>
      applicationAuthRateLimiter.assertOperatorInvitation({
        realmId: server.realmId,
        userId: "invited-user",
        secret: "invitation-limit-secret",
      });
    for (let attempt = 0; attempt < 5; attempt++) {
      await redeem();
    }
    await expect(redeem()).rejects.toMatchObject({ statusCode: 429 });
    const first = await phoneSignIn(phoneNumber);
    const second = await phoneSignIn(phoneNumber, undefined, other, sender);
    const renamed = await first.api.headless(
      "/account/profile/update",
      { firstName: "Mina", lastName: null },
      first.tokens.access_token,
    );
    expect(renamed.json()).toEqual({ status: "profile_updated" });
    const again = [
      await phoneSignIn(phoneNumber),
      await phoneSignIn(phoneNumber, undefined, other, sender),
    ];
    const profiles = [
      await userinfo(again[0].tokens.access_token),
      await userinfo(again[1].tokens.access_token, other),
    ];
    expect(profiles.map(({ name }) => name)).toEqual(["Mina", "User"]);
    const subjects = profiles.map(({ sub }) => sub);
    expect(subjects).toEqual([
      decodeJwt(first.tokens.access_token).sub,
      decodeJwt(second.tokens.access_token).sub,
    ]);
    expect(subjects[0]).not.toBe(subjects[1]);
    for (const query of [
      "SELECT id FROM iam.platform_user WHERE id=ANY($1)",
      "SELECT user_id FROM iam.organization_member WHERE user_id=ANY($1)",
      "SELECT user_id FROM iam.operator_assignment WHERE user_id=ANY($1)",
    ]) {
      expect((await fixture.pool.query(query, [subjects])).rows).toEqual([]);
    }
    // Phone sign-ins, in turn, leave the budget of another invited user untouched.
    await applicationAuthRateLimiter.assertOperatorInvitation({
      realmId: server.realmId,
      userId: "second-invited-user",
      secret: "invitation-limit-secret",
    });
  });

  it("SC-f2zy SC-f2zw keeps platform authenticator codes out of application phone sign-in and delivery", async () => {
    const password = random();
    const email = "enrolled@example.test";
    const platform = oauth(server.app, server.platform);
    const outbox = async () =>
      (await fixture.pool.query("SELECT id FROM iam.auth_delivery ORDER BY id")).rows;
    const before = { records: records.length, outbox: await outbox() };
    const { access_token } = await platform.signIn(email, password, true);
    const manage = (operation: string, fields: object) =>
      platform.headless("/account/two-factor/" + operation, fields, access_token);
    const { totpURI, backupCodes } = (await manage("enable", { password })).json();
    const key = new URL(totpURI).searchParams.get("secret")!;
    const otp = createOTP(new TextDecoder().decode(base32.decode(key)));
    expect((await manage("confirm", { code: await otp.totp() })).statusCode).toBe(200);
    for (const proof of [
      { method: "totp", code: await otp.totp() },
      { method: "backup", code: backupCodes[0] },
    ]) {
      const { id } = await platform.start();
      const challenge = await platform.step(id, "password/sign-in", { email, password });
      const verified = await platform.step(
        challenge.json().transaction_id,
        "two-factor/verify",
        proof,
      );
      expect(verified.json().status).toBe("completed");
    }
    // Neither setup, sign-in nor recovery reaches the outbox or an application channel.
    expect(records.slice(before.records)).toEqual([]);
    expect(await outbox()).toEqual(before.outbox);

    const phoneNumber = "+12025550175";
    const api = oauth(server.app, client);
    const { id } = await api.start();
    const sent = await api.step(id, "phone-otp/send", { phoneNumber });
    expect(sent.json().status).toBe("otp_sent");
    const { request, secret } = await forward();
    await delivery.finish({ ...request, delivered: true });
    let transaction = sent.json().transaction_id;
    for (const code of [await otp.totp(), backupCodes[1]]) {
      const refused = await api.step(transaction, "phone-otp/verify", { phoneNumber, code });
      expect(refused.statusCode).toBe(400);
      expect(refused.json()).not.toHaveProperty("code");
      transaction = refused.json().transaction_id ?? transaction;
    }
    const verified = await api.step(transaction, "phone-otp/verify", { phoneNumber, code: secret });
    expect(verified.json().status).toBe("completed");
  });

  it("SC-ia2a keeps SMS sign-in unavailable in a realm without a delivery profile", async () => {
    const target = await server.provision();
    await enableCodes(target);
    const { realm } = await server.kernel.authRealms.resolve({
      kind: "application",
      applicationId: applicationId(target),
    });
    expect(await delivery.available(realm, "sms")).toBe(false);
    const api = oauth(server.app, target);
    expect((await api.headless("/configuration")).json().methods.phoneOtp.signIn).toBe(false);
    const before = notifications.length;
    const { id } = await api.start();
    const refused = await api.step(id, "phone-otp/send", { phoneNumber: "+12025550176" });
    expect(refused.statusCode).toBe(404);
    const { rows } = await fixture.pool.query(
      "SELECT id FROM iam.auth_delivery WHERE realm_id=$1",
      [realm.id],
    );
    expect(rows).toEqual([]);
    expect(notifications).toHaveLength(before);
  });

  it("SC-ia2b rejects a sender identity that is not a project id and keeps the profile", async () => {
    const id = applicationId(client);
    const { realm } = await server.kernel.authRealms.resolve({
      kind: "application",
      applicationId: id,
    });
    if (realm.kind !== "application") {
      throw new Error("Missing application realm");
    }
    const actor = { id: randomUUID(), requestId: randomUUID() };
    const manager = iamTransactions(fixture.db);
    const service = new ApplicationAuthAdminManagementService(
      new ApplicationAuthAdminMutationRepository(fixture.db, manager, keyring),
      server.kernel.repository.applicationUser,
      manager,
      {
        subject: actor.id,
        authorize: async () => true,
        authorizeProtectedResource: async () => true,
      },
      new BrokerApplicationAuthAuditAdapter(server.auditTransport, fixture.db, "test"),
      { validate: async () => ({ status: "valid" as const }) },
      { isConfiguredForApplication: async () => true },
      { invalidateApplication: () => {}, invalidateUser: () => {} },
    );
    const save = (senderIdentity: string) =>
      service.updateAuth(
        {
          organizationId: realm.organizationId,
          applicationId: id,
          emailDelivery: {
            ...NOTIFICATIONS_EMAIL_TEMPLATE_IDS,
            transportProfile: "notifications",
            senderIdentity,
          },
        },
        actor,
      );
    const before = await configurations.findDeliveryProfile(id);
    await expect(save("project")).rejects.toMatchObject({
      code: "INVALID_INPUT",
      details: { issues: [expect.objectContaining({ path: ["senderIdentity"] })] },
    });
    expect(await configurations.findDeliveryProfile(id)).toEqual(before);
    await save(projectId);
  });

  it("SC-ia2c hides methods without a usable sender and follows provider availability", async () => {
    const target = await server.provision();
    const own = await addProject(target, "deleted-sender");
    await setSender(target, own);
    await enableCodes(target);
    const api = oauth(server.app, target);
    const password = random();
    const grant = await api.signIn("sender@example.test", password, true);
    const available = async () => {
      const { emailOtp, phoneOtp } = (await api.headless("/configuration")).json().methods;
      return { email: emailOtp.signIn, phone: phoneOtp.signIn };
    };
    expect(await available()).toEqual({ email: true, phone: true });
    try {
      emailAvailable = false;
      expect(await available()).toEqual({ email: false, phone: true });
      emailAvailable = true;
      smsAvailable = false;
      expect(await available()).toEqual({ email: true, phone: false });
    } finally {
      emailAvailable = true;
      smsAvailable = true;
    }
    expect(await available()).toEqual({ email: true, phone: true });

    const queued = await api.step((await api.start()).id, "phone-otp/send", {
      phoneNumber: "+12025550177",
    });
    expect(queued.json().status).toBe("otp_sent");
    const before = notifications.length;
    const {
      rows: [row],
    } = await fixture.pool.query(
      "UPDATE iam.auth_delivery SET attempts=1 WHERE project_id=$1 RETURNING id",
      [own],
    );
    await fixture.pool.query("UPDATE iam.project SET deleted_at=now() WHERE id=$1", [own]);
    const unusable = async () => {
      expect(await available()).toEqual({ email: false, phone: false });
      for (const [step, fields] of [
        ["email-otp/send", { email: "sender@example.test" }],
        ["phone-otp/send", { phoneNumber: "+12025550178" }],
      ] as const) {
        expect((await api.step((await api.start()).id, step, fields)).statusCode).toBe(404);
      }
    };
    await unusable();
    expect(await delivery.send({ id: row.id, attempt: 1 })).toBe("cancelled");
    await delivery.record({ id: row.id, attempt: 1 }, "cancelled");
    await setSender(target, projectId);
    await unusable();
    expect(notifications).toHaveLength(before);
    expect((await userinfo(grant.access_token, target)).sub).toBe(
      decodeJwt(grant.access_token).sub,
    );
    expect((await api.refresh(grant.refresh_token)).statusCode).toBe(200);
  });

  it("SC-k4jo gives the same reset response when the email queue is unavailable", async () => {
    const api = oauth(server.app, client);
    const email = "queue-outage@example.test";
    const { sub } = decodeJwt((await api.signIn(email, random(), true)).access_token);
    await fixture.pool.query(`
      CREATE FUNCTION iam.test_queue_outage() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'email queue outage'; END $$;
      CREATE TRIGGER test_queue_outage BEFORE INSERT ON iam.auth_delivery
        FOR EACH ROW EXECUTE FUNCTION iam.test_queue_outage();
    `);
    try {
      const request = async (address: string) => {
        const { id } = await api.start();
        const before = server.audit.length;
        const response = await api.step(id, "password/forgot", {
          email: address,
          reset_uri: "https://app.example.test/reset",
        });
        expect(response.statusCode).toBe(200);
        expect(response.json().status).toBe("reset_link_sent");
        return {
          fields: Object.keys(response.json()).toSorted(),
          audit: server.audit.slice(before).map(({ reasonCategory }) => reasonCategory),
        };
      };
      const existing = await request(email);
      const unknown = await request("queue-unknown@example.test");
      expect(existing.fields).toEqual(unknown.fields);
      expect(existing.audit).toContain("delivery_unavailable");
      expect(unknown.audit).not.toContain("delivery_unavailable");
      const { rows } = await fixture.pool.query(
        "SELECT id FROM iam.auth_verification WHERE user_id=$1 AND purpose='recovery'",
        [sub],
      );
      expect(rows).toEqual([]);
    } finally {
      await fixture.pool.query("DROP FUNCTION iam.test_queue_outage() CASCADE");
    }
  });

  it("SC-k4jp returns a reset link opened two hours later to the client page", async () => {
    const api = oauth(server.app, client);
    const email = "late-reset@example.test";
    const reset_uri = "https://app.example.test/reset";
    const { sub } = decodeJwt((await api.signIn(email, random(), true)).access_token);
    const { id } = await api.start();
    expect((await api.step(id, "password/forgot", { email, reset_uri })).json().status).toBe(
      "reset_link_sent",
    );
    const { request, secret } = await forward();
    await delivery.finish({ ...request, delivered: true });
    const visit = async () =>
      new URL((await browser(server.app, client).visit(secret)).headers.location!);
    const live = await visit();
    expect(live.origin + live.pathname).toBe(reset_uri);
    expect(live.searchParams.get("token")).toBeTruthy();
    const aged = await fixture.pool.query(
      "UPDATE iam.auth_verification SET created_at=created_at-interval '2 hours',expires_at=expires_at-interval '2 hours' WHERE user_id=$1 AND purpose='recovery'",
      [sub],
    );
    expect(aged.rowCount).toBe(1);
    expect((await visit()).href).toBe(reset_uri + "?error=invalid_token");
  });

  it("SC-p7o4 stores a valid E.164 number after its code is confirmed", async () => {
    const phoneNumber = "+380504524260";
    await phoneSignIn(phoneNumber);
    const { rows } = await fixture.pool.query(
      "SELECT phone_number_verified FROM iam.auth_user WHERE phone_number=$1",
      [phoneNumber],
    );
    expect(rows).toEqual([{ phone_number_verified: true }]);
  });
  it("SC-p7o8 passes a verified phone in claims only with the profile scope and an active grant", async () => {
    const phoneNumber = "+380671234567";
    const { api, tokens } = await phoneSignIn(phoneNumber, "openid profile email offline_access");
    const request = (token: string) =>
      server.app.send({
        method: "GET",
        url: client.base + "/oauth2/userinfo",
        headers: { authorization: "Bearer " + token },
      });
    const info = await request(tokens.access_token);
    expect(info.statusCode).toBe(200);
    for (const claims of [info.json(), decodeJwt(tokens.id_token)]) {
      expect(claims).toMatchObject({ phone_number: phoneNumber, phone_number_verified: true });
      for (const absent of ["email", "email_verified", "syntheticEmail", "realmId"]) {
        expect(claims).not.toHaveProperty(absent);
      }
    }
    const limited = await phoneSignIn(phoneNumber, "openid email");
    const withoutProfile = await request(limited.tokens.access_token);
    expect(withoutProfile.statusCode).toBe(200);
    expect(withoutProfile.json().sub).toBe(info.json().sub);
    expect(withoutProfile.json()).not.toHaveProperty("phone_number");
    expect(withoutProfile.json()).not.toHaveProperty("phone_number_verified");

    const access = await api.protocol("revoke", { token: tokens.access_token });
    expect(access.statusCode).toBe(400);
    expect(access.json().error).toBe("unsupported_token_type");
    expect((await request(tokens.access_token)).statusCode).toBe(200);
    expect((await api.protocol("revoke", { token: tokens.refresh_token })).statusCode).toBe(200);
    const revoked = await request(tokens.access_token);
    expect(revoked.statusCode).toBe(401);
    expect(revoked.body).not.toMatch(/phone|email/u);
  });
  it("SC-8qd3 retires a queued OTP as soon as its replacement commits", async () => {
    const original = oauth(server.app, client);
    const send = async (api: typeof original) => {
      const tx = await api.start();
      return api.step(tx.id, "email-otp/send", { email: "replace@example.test" });
    };
    expect((await send(original)).json().status).toBe("otp_sent");
    const previous = await forward();
    // The first source is still cooling down. A second device can supersede its request.
    expect((await send(original)).statusCode).toBe(429);
    expect(Boolean(await delivery.seal(previous.request))).toBe(true);
    // Replacement must use the recipient even when the provider changes its opaque key.
    const changed = await fixture.pool.query(
      "UPDATE iam.auth_verification SET identifier=$1 WHERE purpose='email_otp' AND address=$2",
      [randomUUID(), "replace@example.test"],
    );
    expect(changed.rowCount).toBe(1);
    expect((await send(oauth(server.app, client))).json().status).toBe("otp_sent");
    expect(await delivery.seal(previous.request)).toBeNull();
    const next = await forward();
    expect(next.request.reference).not.toBe(previous.request.reference);
    await delivery.finish({ ...previous.request, delivered: false });
    expect(Boolean(await delivery.seal(next.request))).toBe(true);
    await delivery.finish({ ...next.request, delivered: true });
  });

  it("sends a reset URL only while the project remains active, and cancels its ticket on terminal failure", async () => {
    const api = oauth(server.app, client);
    const email = "reset@example.test";
    await api.signIn(email, random(), true);
    const tx = await api.start();
    const response = await api.step(tx.id, "password/forgot", {
      email,
      reset_uri: "https://app.example.test/reset",
    });
    expect(response.json().status).toBe("reset_link_sent");
    const { request, secret } = await forward();
    expect(secret.startsWith(api.issuer + "/headless/v1/password/reset-link?ref=")).toBe(true);
    const link = new URL(secret);
    const result = await server.app.send({ method: "GET", url: link.pathname + link.search });
    expect(result.statusCode).toBe(303);
    const target = new URL(result.headers.location!);
    expect(target.origin + target.pathname).toBe("https://app.example.test/reset");
    expect(target.searchParams.get("token")).toBeTruthy();
    await fixture.pool.query("UPDATE iam.project SET status='inactive' WHERE id=$1", [projectId]);
    try {
      expect(await delivery.seal(request)).toBeNull();
      const config = await api.headless("/configuration");
      expect(config.json().methods.password.reset).toBe(false);
    } finally {
      await fixture.pool.query("UPDATE iam.project SET status='active' WHERE id=$1", [projectId]);
    }
    await delivery.finish({ ...request, delivered: false });
    expect(await delivery.seal(request)).toBeNull();
    const cancelled = await server.app.send({ method: "GET", url: link.pathname + link.search });
    expect(cancelled.statusCode).toBe(303);
    expect(new URL(cancelled.headers.location!).search === "?error=invalid_token").toBe(true);
    const token = target.searchParams.get("token");
    expect((await api.headless("/password/reset", { token, password: random() })).statusCode).toBe(
      400,
    );
  });

  it("SC-8qsd verifies the signed client link in PostgreSQL and requires a live email provider before replacing a pending address", async () => {
    const id = client.base.split("/").at(-1)!;
    const api = oauth(server.app, client);
    const email = "application-required@example.test";
    const password = random();
    const verify_uri = new URL("/verify", client.redirect).href;
    await configurations.update(id, { emailVerificationRequired: true });
    try {
      const tx = await api.start();
      const signup = await api.step(tx.id, "password/sign-up", {
        email,
        password,
        firstName: "Test",
        verify_uri,
      });
      expect(signup.json().status).toBe("verification_required");
      const verification = await forward();
      await delivery.finish({ ...verification.request, delivered: true });
      const link = new URL(verification.secret);
      expect(link.pathname).toBe(client.base + "/headless/v1/email-verification/link");
      const visit = () => browser(server.app, client).visit(link.href);
      const redirects = (url: string) =>
        fixture.pool.query(
          "UPDATE iam.oauth_client SET redirect_uris=ARRAY[$1::text] WHERE client_id=$2",
          [url, client.clientId],
        );
      await redirects("https://changed.example.test/callback");
      try {
        const denied = await visit();
        expect(denied.statusCode).toBe(400);
        expect(denied.headers.location).toBeUndefined();
      } finally {
        await redirects(client.redirect);
      }
      emailAvailable = false;
      const unverified = await api.start();
      const challenge = await api.step(unverified.id, "password/sign-in", { email, password });
      expect(challenge.json().status).toBe("verification_required");
      expect(challenge.json()).not.toHaveProperty("code");
      emailAvailable = true;
      const confirmed = await visit();
      expect(confirmed.statusCode).toBe(303);
      expect(confirmed.headers.location).toBe(verify_uri + "?email_verified=true");
      expect((await visit()).headers.location).toBe(verify_uri + "?error=invalid_token");
      emailAvailable = false;
      const grant = await api.signIn(email, password);
      emailAvailable = true;
      const confirm_uri = new URL("/confirm", client.redirect).href;
      const change = (newEmail: string) =>
        api.headless(
          "/account/email/change",
          { newEmail, currentPassword: password, confirm_uri },
          grant.access_token,
        );
      const newEmail = "confirmed-application@example.test";
      expect((await change(newEmail)).json().status).toBe("verification_required");
      const outstanding = () =>
        fixture.pool.query(
          "SELECT d.id,d.verification_id,d.envelope,v.value,v.expires_at,u.pending_email FROM iam.auth_delivery d JOIN iam.auth_verification v ON v.id=d.verification_id JOIN iam.auth_user u ON u.id=v.user_id WHERE u.email=$1",
          [email],
        );
      const first = await outstanding();
      expect(first.rows).toEqual([expect.objectContaining({ pending_email: newEmail })]);
      emailAvailable = false;
      const sessions = await api.headless("/account/sessions", undefined, grant.access_token);
      expect(sessions.json().canChangeEmail).toBe(false);
      const unavailable = await change("unavailable@example.test");
      expect(unavailable.statusCode).toBe(503);
      expect(unavailable.json().error).toBe("delivery_unavailable");
      expect((await outstanding()).rows).toEqual(first.rows);
      emailAvailable = true;
      const reference = first.rows[0].id;
      await delivery.finish({ reference, projectId, delivered: false });
      expect((await outstanding()).rows).toEqual([]);
      expect(
        (
          await fixture.pool.query("SELECT pending_email FROM iam.auth_user WHERE email=$1", [
            email,
          ])
        ).rows,
      ).toEqual([{ pending_email: null }]);
      expect((await change(newEmail)).json().status).toBe("verification_required");
      const confirmation = await forward();
      // A late preflight failure cannot cancel another attempt that already bound the proof.
      await delivery.finish({
        reference: confirmation.request.reference,
        projectId,
        delivered: false,
      });
      expect((await outstanding()).rows).toHaveLength(1);
      await delivery.finish({ ...confirmation.request, delivered: true });
      const target = new URL(confirmation.secret);
      expect(target.origin + target.pathname).toBe(confirm_uri);
      const result = await api.headless(
        "/account/email/confirm",
        { ticket: target.searchParams.get("ticket") },
        grant.access_token,
      );
      expect(result.json().status).toBe("email_changed");
      expect(
        (
          await fixture.pool.query(
            "SELECT email_verified,pending_email FROM iam.auth_user WHERE email=$1",
            [newEmail],
          )
        ).rows,
      ).toEqual([{ email_verified: true, pending_email: null }]);
    } finally {
      emailAvailable = true;
      await configurations.update(id, { emailVerificationRequired: false });
    }
  });

  it("SC-7zsd rotates live SMS proofs and deliveries in bounded batches and retires expired ciphertext", async () => {
    const next = new ApplicationAuthKeyring(
      new EnvironmentApplicationAuthRootKeyProvider({
        activeVersion: 2,
        keys: new Map([[2, targetKey]]),
      }),
    );
    const api = oauth(server.app, client);
    const send = async (phoneNumber: string, device = api) => {
      const tx = await device.start();
      const sent = await device.step(tx.id, "phone-otp/send", { phoneNumber });
      expect(sent.json().status).toBe("otp_sent");
      return sent.json().transaction_id;
    };
    const number = "+12025550144";
    const transaction = await send(number);
    await send("+12025550145", oauth(server.app, client));
    await fixture.pool.query(
      "UPDATE iam.auth_verification SET expires_at=now()-interval '1 second' WHERE purpose='phone_otp' AND address=$1",
      ["+12025550145"],
    );
    const third = oauth(server.app, client);
    const expired = await third.start();
    expect(
      (
        await third.step(expired.id, "email-otp/send", { email: "expired-rotation@example.test" })
      ).json().status,
    ).toBe("otp_sent");
    await fixture.pool.query(
      "UPDATE iam.auth_delivery SET expires_at=now()-interval '1 second' WHERE purpose='email_otp'",
    );
    const old = await fixture.pool.query(
      "SELECT d.id,d.realm_id,d.verification_id,d.envelope,v.value FROM iam.auth_delivery d JOIN iam.auth_verification v ON v.id=d.verification_id WHERE v.purpose='phone_otp' AND v.address=$1",
      [number],
    );
    expect(old.rowCount).toBe(1);
    const row = old.rows[0];
    await expect(
      fixture.pool.query("UPDATE iam.auth_delivery SET key_version=2 WHERE id=$1", [row.id]),
    ).rejects.toMatchObject({ code: "23514" });
    let remaining = Infinity;
    let proofs = 0,
      deliveries = 0;
    const lock = await fixture.pool.connect();
    try {
      await lock.query("BEGIN");
      await lock.query("SELECT id FROM iam.auth_delivery WHERE id=$1 FOR UPDATE", [row.id]);
      for (let pass = 0; pass < 30 && remaining > 1; pass++) {
        const batch = await configurations.reencryptStoredSecrets(1, 2, 1);
        expect(
          batch.factors +
            batch.phoneOtps +
            batch.deliveries +
            batch.signingKeys +
            batch.providers +
            batch.accounts,
        ).toBe(1);
        expect(batch.remaining).toBeLessThan(remaining);
        remaining = batch.remaining;
        proofs += batch.phoneOtps;
        deliveries += batch.deliveries;
      }
      expect({ remaining, proofs, deliveries }).toEqual({ remaining: 1, proofs: 2, deliveries: 1 });
      expect(await configurations.reencryptStoredSecrets(1, 2)).toMatchObject({
        remaining: 1,
        deliveries: 0,
      });
    } finally {
      await lock.query("ROLLBACK");
      lock.release();
    }
    expect(await configurations.reencryptStoredSecrets(1, 2)).toMatchObject({
      remaining: 0,
      deliveries: 1,
    });
    const live = await fixture.pool.query(
      "SELECT d.id,d.key_version,d.envelope,v.value FROM iam.auth_delivery d JOIN iam.auth_verification v ON v.id=d.verification_id",
    );
    expect(live.rows).toEqual([expect.objectContaining({ id: row.id, key_version: 2 })]);
    for (const [field, context] of [
      ["value", authPayloadContext("phone-otp", row.realm_id, row.verification_id)],
      ["envelope", authPayloadContext("delivery", row.realm_id, row.id)],
    ] as const) {
      expect(
        next.decrypt(live.rows[0][field], context) === keyring.decrypt(row[field], context),
      ).toBe(true);
    }
    const { secret, request } = await forward();
    await delivery.finish({ ...request, delivered: true });
    const verified = await api.step(transaction, "phone-otp/verify", {
      phoneNumber: number,
      code: secret,
    });
    expect(verified.json().status).toBe("completed");
    const realms = await fixture.pool.query(
      "SELECT application_id FROM iam.auth_realm WHERE application_id IS NOT NULL",
    );
    for (const realm of realms.rows) {
      await configurations.rotateRealmSecret(realm.application_id, 2);
    }
    await configurations.rotatePlatformSecret(2);
    await configurations.reencryptStoredSecrets(1, 2);
    const restarted = new ApplicationAuthConfigurationRepository(
      fixture.db,
      iamTransactions(fixture.db),
      next,
      new ApplicationAuthLiveStateInvalidationBus(),
    );
    expect(await restarted.listUsedKeyVersions()).toEqual([2]);
    await restarted.assertKeyringReady();
  });
});
