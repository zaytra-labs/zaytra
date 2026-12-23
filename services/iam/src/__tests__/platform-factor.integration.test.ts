import { initialInstancePolicy, instancePolicy } from "@zaytra/service-config/platform";
import { iamGauges } from "../gauges.js";
import { installSettings } from "../repositories/organization/instance.js";
import { describe, expect, it } from "@jest/globals";
import { randomBytes } from "node:crypto";
import { decodeJwt } from "jose";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { iamTransactions } from "../infrastructure/db/database.js";
import { ApplicationAuthConfigurationRepository } from "../repositories/ApplicationAuthConfigurationRepository.js";
import { bootstrapOperator } from "../repositories/user/operatorAccess.js";
import {
  ApplicationAuthKeyring,
  EnvironmentApplicationAuthRootKeyProvider,
} from "../services/ApplicationAuthKeyring.js";
import { platformSettings, realmDatabase } from "./support/realmDatabase.js";
import { oauth, random, realmHttp } from "./support/realmHttp.js";
import { testMail } from "./support/realmFactory.js";

const url = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;

it("SC-f8op keeps MFA optional on a fresh instance and requires a viable primary method", () => {
  expect(initialInstancePolicy.requireMfa).toBe(false);
  expect(
    instancePolicy.safeParse({
      ...initialInstancePolicy,
      requireMfa: true,
      passwordSignIn: false,
      emailOtpSignIn: true,
    }).success,
  ).toBe(false);
});

integration("Platform authenticator across clients and root key rotation", () => {
  it("SC-f8rq SC-f8rv enforces the installed policy on both clients without a setup grant", async () => {
    const fixture = await realmDatabase(url!);
    const ops = {
      clientSecret: random(),
      callbackUrls: ["https://ops.example.test/api/auth/callback"],
    };
    const settings = { ...platformSettings(), ops };
    const server = await realmHttp(fixture, { settings, delivery: testMail(async () => {}) });
    const admin = oauth(server.app, server.platform);
    const operator = oauth(server.app, {
      ...server.platform,
      base: "/auth/ops",
      clientId: "zaytra-ops",
      authorization: "Basic " + Buffer.from("zaytra-ops:" + ops.clientSecret).toString("base64"),
      resource: "urn:zaytra:ops",
      redirect: ops.callbackUrls[0]!,
    });
    try {
      const email = "setup-owner@example.test";
      const password = random();
      const original = await admin.signIn(email, password, true);
      const user = decodeJwt(original.access_token).sub!;
      await fixture.pool.query("UPDATE iam.auth_user SET email_verified=true WHERE id=$1", [user]);
      const manager = iamTransactions(fixture.db);
      await bootstrapOperator(manager, user, "test");
      const opsGrant = await operator.signIn(email, password);
      const limits = Object.fromEntries(
        iamGauges.filter((g) => g.scope === "instance").map((g) => [g.key, g.default]),
      );
      await fixture.pool.query(
        "INSERT INTO iam.policy_snapshots VALUES ('instance','test',$1) ON CONFLICT DO NOTHING",
        [
          JSON.stringify({
            scope: "instance",
            target: "test",
            service: "iam",
            revision: 1,
            limits,
          }),
        ],
      );
      const install = (revision: number, requireMfa: boolean) =>
        manager.run(() =>
          installSettings(
            manager.getConnection(),
            {
              instance: "test",
              revision,
              settings: { ...initialInstancePolicy, requireMfa },
            },
            true,
          ),
        );
      await install(1, true);
      expect((await admin.refresh(original.refresh_token)).statusCode).toBeGreaterThanOrEqual(400);
      expect((await operator.refresh(opsGrant.refresh_token)).statusCode).toBeGreaterThanOrEqual(
        400,
      );
      expect(
        (await admin.headless("/account/sessions", undefined, original.access_token)).statusCode,
      ).toBe(401);
      for (const client of [admin, operator]) {
        const denied = await client.step((await client.start()).id, "email-otp/send", { email });
        expect(denied.statusCode).toBe(404);
      }
      const passwordStep = await operator.step((await operator.start()).id, "password/sign-in", {
        email,
        password,
      });
      expect(passwordStep.headers["set-cookie"]).toBeUndefined();
      const setup = passwordStep.json();
      expect(setup.status).toBe("two_factor_setup_required");
      expect(setup.code).toBeUndefined();
      expect(setup.token).toBeUndefined();
      expect(
        (
          await fixture.pool.query("SELECT factor_state FROM iam.auth_session WHERE user_id=$1", [
            user,
          ])
        ).rows,
      ).toEqual([{ factor_state: "setup" }]);
      const otp = createOTP(
        new TextDecoder().decode(base32.decode(new URL(setup.totpURI).searchParams.get("secret")!)),
      );
      const confirmation = await operator.step(setup.transaction_id, "two-factor/verify", {
        method: "totp",
        code: await otp.totp(),
      });
      expect(confirmation.json().status).toBe("sign_in_required");
      expect(confirmation.json().code).toBeUndefined();
      expect(
        (await fixture.pool.query("SELECT FROM iam.auth_session WHERE user_id=$1", [user]))
          .rowCount,
      ).toBe(0);
      for (const [index, client] of [admin, operator].entries()) {
        const attempt = await client.start();
        const challenge = await client.step(attempt.id, "password/sign-in", { email, password });
        expect(challenge.json().status).toBe("two_factor_required");
        const verified = await client.step(challenge.json().transaction_id, "two-factor/verify", {
          method: "backup",
          code: setup.backupCodes[index],
        });
        expect(verified.json().status).toBe("completed");
        const grant = await client.tokens(verified.json().code, attempt.verifier);
        if (!index) {
          expect(
            (await admin.headless("/account/sessions", undefined, grant.access_token)).json(),
          ).toMatchObject({
            requireMfa: true,
            twoFactorEnabled: true,
          });
          expect(
            (await admin.headless("/account/two-factor/disable", { password }, grant.access_token))
              .statusCode,
          ).toBeGreaterThanOrEqual(400);
        }
      }
      await install(2, false);
      expect(
        (await admin.step((await admin.start()).id, "password/sign-in", { email, password })).json()
          .status,
      ).toBe("two_factor_required");
      const evidence = JSON.stringify(server.audit);
      for (const secret of [password, setup.totpURI, ...setup.backupCodes]) {
        expect(evidence).not.toContain(secret);
      }
    } finally {
      await server.close();
      await fixture.close();
    }
  }, 30000);

  it("SC-s7fa SC-f2zz SC-s7mf SC-f2vb SC-f2zt uses the enrolled factor in Ops and Admin after retiring the old key", async () => {
    const fixture = await realmDatabase(url!);
    const ops = {
      clientSecret: random(),
      callbackUrls: ["https://ops.example.test/api/auth/callback"],
    };
    const settings = { ...platformSettings(), ops };
    const next = randomBytes(32);
    const keyring = new ApplicationAuthKeyring(
      new EnvironmentApplicationAuthRootKeyProvider({
        activeVersion: 1,
        keys: new Map([
          [1, randomBytes(32)],
          [2, next],
        ]),
      }),
    );
    const email = "factor-owner@example.test";
    const password = random();
    let mailCode = "";
    const delivery = testMail(async (_, secret) => {
      mailCode = secret;
    });
    const first = await realmHttp(fixture, { settings, keyring, delivery });
    try {
      const admin = oauth(first.app, first.platform);
      const grant = await admin.signIn(email, password, true);
      const user = decodeJwt(grant.access_token).sub!;
      await fixture.pool.query("UPDATE iam.auth_user SET email_verified=true WHERE id=$1", [user]);
      const manager = iamTransactions(fixture.db);
      await bootstrapOperator(manager, user, "test");
      const setup = await admin.headless(
        "/account/two-factor/enable",
        { password },
        grant.access_token,
      );
      expect(setup.statusCode).toBe(200);
      const { totpURI, backupCodes } = setup.json();
      const otp = createOTP(
        new TextDecoder().decode(base32.decode(new URL(totpURI).searchParams.get("secret")!)),
      );
      expect(
        (
          await admin.headless(
            "/account/two-factor/confirm",
            { code: await otp.totp() },
            grant.access_token,
          )
        ).statusCode,
      ).toBe(200);
      // Platform social sign-in is disabled even if application providers exist.
      const social = await admin.step((await admin.start()).id, "social/start", {
        provider: "google",
      });
      expect(social.statusCode).toBe(404);
      const sent = await admin.step((await admin.start()).id, "email-otp/send", { email });
      expect(sent.json().status).toBe("otp_sent");
      expect(mailCode).toMatch(/^[0-9]{6}$/u);
      const denied = await admin.step(sent.json().transaction_id, "email-otp/verify", {
        email,
        otp: mailCode,
      });
      expect(denied.json().error).toBe("invalid_grant");
      expect(
        (await fixture.pool.query("SELECT id FROM iam.auth_session WHERE user_id=$1", [user]))
          .rowCount,
      ).toBe(0);
      const config = new ApplicationAuthConfigurationRepository(
        fixture.db,
        manager,
        keyring,
        first.kernel.applicationAuthLiveStateInvalidation,
      );
      await config.rotatePlatformSecret(2);
      expect(await config.listUsedKeyVersions()).toEqual([1, 2]);
      expect(await config.reencryptStoredSecrets(1, 2)).toMatchObject({ factors: 1, remaining: 0 });
      expect(await config.listUsedKeyVersions()).toEqual([2]);
      const onlyNext = new ApplicationAuthKeyring(
        new EnvironmentApplicationAuthRootKeyProvider({
          activeVersion: 2,
          keys: new Map([[2, next]]),
        }),
      );
      const second = await realmHttp(fixture, {
        replica: true,
        settings,
        keyring: onlyNext,
        delivery,
      });
      try {
        const operator = oauth(second.app, {
          ...second.platform,
          base: "/auth/ops",
          clientId: "zaytra-ops",
          authorization:
            "Basic " + Buffer.from("zaytra-ops:" + ops.clientSecret).toString("base64"),
          resource: "urn:zaytra:ops",
          redirect: ops.callbackUrls[0]!,
        });
        const recovery = oauth(second.app, second.platform);
        const sessions = async () =>
          (await fixture.pool.query("SELECT id FROM iam.auth_session WHERE user_id=$1", [user]))
            .rowCount;
        const invalid = await recovery.start();
        const challenged = await recovery.step(invalid.id, "password/sign-in", { email, password });
        const failed = await recovery.step(challenged.json().transaction_id, "two-factor/verify", {
          method: "backup",
          code: backupCodes[0]!.replace(/^./, (letter: string) => (letter === "a" ? "b" : "a")),
        });
        expect(failed.statusCode).toBeGreaterThanOrEqual(400);
        expect(second.audit.some((event) => event.action === "backup_consumed")).toBe(false);
        expect(second.audit).toContainEqual(
          expect.objectContaining({
            phase: "result",
            action: "factor_recovery",
            outcome: "failure",
            providerEntered: true,
          }),
        );
        for (const [client, method] of [
          [operator, "totp"],
          [recovery, "backup"],
        ] as const) {
          const attempt = await client.start();
          const before = { events: second.audit.length, sessions: await sessions() };
          const challenge = await client.step(attempt.id, "password/sign-in", { email, password });
          expect(challenge.json().status).toBe("two_factor_required");
          expect(challenge.json()).not.toHaveProperty("code");
          const signedIn = () =>
            second.audit
              .slice(before.events)
              .filter(
                (event) =>
                  ["sign_in", "factor_recovery"].includes(event.action) &&
                  event.outcome === "success",
              );
          // The history names the challenge, and nothing counts as a completed sign-in yet.
          expect(second.audit.slice(before.events)).toContainEqual(
            expect.objectContaining({ action: "factor_challenge", phase: "result" }),
          );
          expect(signedIn()).toEqual([]);
          expect(await sessions()).toBe(before.sessions);
          const verification = {
            method,
            code: method === "totp" ? await otp.totp() : backupCodes[0],
          };
          // The challenge belongs to the client that started it.
          const other = client === operator ? recovery : operator;
          const crossed = await other.step(
            challenge.json().transaction_id,
            "two-factor/verify",
            verification,
          );
          expect(crossed.statusCode).toBeGreaterThanOrEqual(400);
          expect(await sessions()).toBe(before.sessions);
          const result = await client.step(
            challenge.json().transaction_id,
            "two-factor/verify",
            verification,
          );
          expect(result.json()).toMatchObject({
            status: "completed",
            state: attempt.fields.state,
          });
          expect(signedIn()).toEqual([
            expect.objectContaining({
              phase: "result",
              action: method === "totp" ? "sign_in" : "factor_recovery",
            }),
          ]);
          await client.tokens(result.json().code, attempt.verifier);
          const repeated = await client.step(
            challenge.json().transaction_id,
            "two-factor/verify",
            verification,
          );
          expect(repeated.statusCode).toBeGreaterThanOrEqual(400);
        }
        // A used backup code completes no other authorization.
        const again = await recovery.step((await recovery.start()).id, "password/sign-in", {
          email,
          password,
        });
        const reused = await recovery.step(again.json().transaction_id, "two-factor/verify", {
          method: "backup",
          code: backupCodes[0],
        });
        expect(reused.statusCode).toBeGreaterThanOrEqual(400);
        // Events from both IAM replicas cross the same Audit boundary.
        const rows = [...first.audit, ...second.audit];
        expect(rows).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              action: "factor_enable",
              phase: "result",
              outcome: "success",
            }),
            expect.objectContaining({
              action: "factor_confirm",
              phase: "result",
              outcome: "success",
            }),
            expect.objectContaining({ action: "factor_challenge", phase: "result", mode: "ops" }),
            expect.objectContaining({
              action: "sign_in",
              safeDiff: expect.objectContaining({ method: "two_factor" }),
              mode: "ops",
              outcome: "success",
            }),
            expect.objectContaining({
              action: "factor_recovery",
              mode: "platform",
              outcome: "success",
            }),
            expect.objectContaining({ action: "backup_consumed", phase: "effect", keyVersion: 2 }),
          ]),
        );
        expect(rows.filter((event) => event.action === "backup_consumed")).toHaveLength(1);
        for (const action of ["factor_enable", "factor_confirm"]) {
          const attempt = rows.find(
            (event) => event.phase === "result" && event.action === action,
          )!;
          expect(
            rows.filter(
              (event) =>
                event.attemptId === attempt.attemptId && event.action === "account_changed",
            ),
          ).toHaveLength(1);
        }
        const journal = JSON.stringify(rows);
        for (const value of [
          email,
          password,
          user,
          totpURI,
          new URL(totpURI).searchParams.get("secret"),
          ...backupCodes,
        ]) {
          expect(journal).not.toContain(value);
        }
        // The factor alone does not open Ops. Another Owner remains, this one loses the assignment.
        const heir = decodeJwt(
          (await recovery.signIn("factor-heir@example.test", password, true)).access_token,
        ).sub!;
        await fixture.pool.query("UPDATE iam.auth_user SET email_verified=true WHERE id=$1", [
          heir,
        ]);
        await fixture.pool.query("UPDATE iam.operator_assignment SET user_id=$2 WHERE user_id=$1", [
          user,
          heir,
        ]);
        const remaining = await sessions();
        const refused = await operator.step((await operator.start()).id, "password/sign-in", {
          email,
          password,
        });
        expect(refused.statusCode).toBe(400);
        expect(refused.json().error).toBe("invalid_grant");
        expect(await sessions()).toBe(remaining);
        const admitted = await recovery.step((await recovery.start()).id, "password/sign-in", {
          email,
          password,
        });
        expect(admitted.json().status).toBe("two_factor_required");
      } finally {
        await second.close();
      }
    } finally {
      await first.close();
      await fixture.close();
    }
  }, 30000);
});
