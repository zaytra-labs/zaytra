import { epochMicroseconds } from "@zaytra/drizzle-query";
import { requireOperatorContext } from "@zaytra/request-context";
import { resolveOperatorContext } from "../services/OperatorContext.js";
import { CommandResults } from "@zaytra/service-runtime";
import { checkpointOperatorCommand } from "../services/OperatorFacts.js";
import { describe, expect, it, jest } from "@jest/globals";
import { claimSystemMail, sendSystemMail, recordSystemMail } from "../services/SystemMail.js";
import { decodeJwt } from "jose";
import { platformUserId } from "../auth/platformUserId.js";
import { readPlatformSettings } from "../auth/platformBootstrap.js";
import { iamTransactions } from "../infrastructure/db/database.js";
import {
  acceptOperatorInvitation,
  bootstrapOperator,
  cancelOperatorInvitation,
  inviteOperator,
  operatorProfile,
  revokeOperator,
  setPlatformBlock,
} from "../repositories/user/operatorAccess.js";
import { sessionMode } from "../repositories/auth-session/lockSessions.js";
import { session } from "../repositories/models/auth.js";
import { platformSettings, realmDatabase } from "./support/realmDatabase.js";
import { oauth, random, realmHttp } from "./support/realmHttp.js";

const url = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
jest.setTimeout(30000);

it("SC-op67 rejects equal hostnames even with separate ports", () => {
  expect(() =>
    readPlatformSettings({
      ADMIN_AUTH_CLIENT_SECRET: random(),
      ADMIN_AUTH_CALLBACK_URLS: '["https://admin.example.test/api/auth/callback"]',
      OPS_AUTH_CLIENT_SECRET: random(),
      OPS_AUTH_CALLBACK_URLS: '["https://admin.example.test:8443/api/auth/callback"]',
    }),
  ).toThrow();
});

integration("Operator access", () => {
  it("SC-op62 SC-op63 SC-op66 SC-op67 SC-op75 SC-oc73 SC-s7op SC-s7ot SC-x7op binds each session and protects the last Owner", async () => {
    const fixture = await realmDatabase(url!);
    const ops = {
      clientSecret: random(),
      callbackUrls: ["https://ops.example.test/api/auth/callback"],
    };
    const server = await realmHttp(fixture, { settings: { ...platformSettings(), ops } });
    try {
      const tenant = oauth(server.app, server.platform);
      const operator = oauth(server.app, {
        ...server.platform,
        base: "/auth/ops",
        clientId: "zaytra-ops",
        authorization: "Basic " + Buffer.from("zaytra-ops:" + ops.clientSecret).toString("base64"),
        resource: "urn:zaytra:ops",
        redirect: ops.callbackUrls[0]!,
      });
      const password = random();
      const email = "owner@example.test";
      const first = await tenant.signIn(email, password, true);
      const other = await tenant.signIn("other@example.test", password, true);
      const userId = decodeJwt(first.access_token).sub!;
      const otherId = decodeJwt(other.access_token).sub!;
      await fixture.pool.query("UPDATE iam.auth_user SET email_verified=true WHERE id=ANY($1)", [
        [userId, otherId],
      ]);
      const manager = iamTransactions(fixture.db);
      // SC-oc72 A replacement executor recovers the original actor, sequence and positions.
      const identity = { commandId: random(), requestHash: "a".repeat(64) };
      // No primary command fact means no new Owner, even if the
      // assignment was already inserted in the uncommitted transaction.
      await expect(
        manager.run(() =>
          checkpointOperatorCommand(new CommandResults("iam", manager), identity, () =>
            bootstrapOperator(manager, userId, "fixture"),
          ),
        ),
      ).rejects.toThrow("Missing transactional operator evidence");
      expect(await operatorProfile(fixture.second, userId)).toBeNull();
      const committed = await manager.run(() =>
        checkpointOperatorCommand(new CommandResults("iam", manager), identity, (capture) =>
          bootstrapOperator(manager, userId, "fixture", capture),
        ),
      );
      expect(committed).toMatchObject({
        changed: true,
        fact: {
          command: "bootstrapOwner",
          actor: "fixture",
          target: userId,
          application: { groupId: "access", positions: [0], subject: { type: "User", id: userId } },
        },
      });
      const replacement = iamTransactions(fixture.second);
      expect(
        await replacement.run(() =>
          checkpointOperatorCommand(new CommandResults("iam", replacement), identity, async () => {
            throw new Error("Repeated assignment");
          }),
        ),
      ).toEqual(committed);
      const crossed = await operator.headless("/transactions", {
        ...operator.startFields().fields,
        redirect_uri: server.platform.redirect,
      });
      expect(crossed.statusCode).toBeGreaterThanOrEqual(400);
      const grant = await operator.signIn(email, password);
      const validation = server.kernel.applicationTokenValidation;
      expect((await validation.validateAdminAccessToken(grant.access_token)).status).toBe(
        "invalid",
      );
      expect((await validation.validateOperatorAccessToken(first.access_token)).status).toBe(
        "invalid",
      );
      expect((await tenant.refresh(grant.refresh_token)).statusCode).toBeGreaterThanOrEqual(400);
      expect((await operator.refresh(first.refresh_token)).statusCode).toBeGreaterThanOrEqual(400);
      const token = await validation.validateOperatorAccessToken(grant.access_token);
      const requestOps = async (query: string, variables?: Record<string, unknown>) => {
        const issued = await server.app.send({
          method: "POST",
          url: "/internal/ops/context",
          headers: {
            authorization: "Bearer " + grant.access_token,
            "x-ops-gateway": server.gatewayKey,
          },
          payload: { service: "iam", body: { query, variables } },
        });
        const { token, body } = issued.json();
        return server.app.send({
          method: "POST",
          url: "/internal/ops/graphql",
          headers: { "x-zaytra-operator-context": token },
          payload: body,
        });
      };
      const admit = () =>
        server.app.send({
          method: "POST",
          url: "/internal/ops/context",
          headers: {
            authorization: "Bearer " + grant.access_token,
            "x-ops-gateway": server.gatewayKey,
          },
          payload: { service: "iam", body: { query: "{ currentOperator { role } }" } },
        });
      try {
        for (const phase of ["started", "result"]) {
          server.auditTransport.reject = (event) =>
            event.action === "operator_admission" && event.phase === phase;
          const refused = await admit();
          expect(refused.statusCode).toBe(503);
          expect(refused.json()).not.toHaveProperty("token");
        }
      } finally {
        server.auditTransport.reject = () => false;
      }
      const signed = await admit();
      const proof = signed.json();
      expect(server.audit).toContainEqual(
        expect.objectContaining({
          action: "operator_admission",
          mode: "ops",
          outcome: "success",
          phase: "result",
        }),
      );
      const submitProof = (token: string, payload: Record<string, unknown>) =>
        server.app.send({
          method: "POST",
          url: "/internal/ops/graphql",
          headers: { "x-zaytra-operator-context": token },
          payload,
        });
      expect((await submitProof(proof.token, proof.body)).json().data.currentOperator.role).toBe(
        "Owner",
      );
      expect(
        (await submitProof(proof.token, { query: "{ operators { userId } }" })).statusCode,
      ).toBe(403);
      expect((await submitProof("x" + proof.token, proof.body)).statusCode).toBe(403);
      for (const field of [{ client_id: "zaytra-admin" }, { resource: "urn:zaytra:admin" }]) {
        expect(
          (await operator.headless("/transactions", { ...operator.startFields().fields, ...field }))
            .statusCode,
        ).toBeGreaterThanOrEqual(400);
      }
      // SC-oc73 Each service resolves only the context that IAM signed for it.
      const issue = async (service: string, query: string) => {
        const issued = await server.app.send({
          method: "POST",
          url: "/internal/ops/context",
          headers: {
            authorization: "Bearer " + grant.access_token,
            "x-ops-gateway": server.gatewayKey,
          },
          payload: { service, body: { query } },
        });
        expect(issued.statusCode).toBe(200);
        return issued.json<{ token: string; body: { query: string } }>();
      };
      const receive = (service: string, { token, body }: { token: string; body: object }) =>
        requireOperatorContext(token, service, body, (input) =>
          resolveOperatorContext(server.kernel, server.gatewayKey, service, input),
        );
      const people = await issue("iam", "{ operators { userId } }");
      const profiles = await issue("operations", "{ profiles { code } }");
      expect(await receive("iam", people)).toMatchObject({ service: "iam", subject: userId });
      expect(await receive("operations", profiles)).toMatchObject({
        service: "operations",
        subject: userId,
      });
      for (const [service, context] of [
        ["operations", people],
        ["iam", profiles],
        // Not even for the body that the other service was asked for.
        ["operations", { ...people, body: profiles.body }],
      ] as const) {
        await expect(receive(service, context)).rejects.toThrow("OPERATOR_ACCESS_DENIED");
      }
      expect((await submitProof(profiles.token, profiles.body)).statusCode).toBe(403);
      const directory = () => requestOps("{ operators { userId role } }");
      const blockSelf = () =>
        requestOps(
          "mutation Block($id: ID!) { setPlatformUserBlocked(userId: $id, blocked: true) }",
          { id: platformUserId(userId) },
        );
      // SC-pa63 The resolver must await a durable acknowledgement before returning rows.
      server.kernel.recordPlatformAction = async () => {
        throw new Error("Unavailable");
      };
      const withheld = (await directory()).json();
      expect(withheld.data).toBeUndefined();
      expect(withheld.errors).toHaveLength(1);
      const unrecorded = await blockSelf();
      expect(unrecorded.statusCode).toBe(503);
      expect(unrecorded.json()).toEqual({ errors: [{ message: "Audit delivery failed" }] });
      const actions: unknown[] = [];
      server.kernel.recordPlatformAction = async (input) => {
        actions.push(input);
      };
      expect((await blockSelf()).json()).toEqual({ errors: [{ message: "Operation rejected" }] });
      expect(actions).toEqual([
        expect.objectContaining({
          actorId: userId,
          role: "Owner",
          action: "operators.accessDenied",
          result: "DENIED",
        }),
      ]);
      expect((await directory()).json().data.operators).toHaveLength(1);
      // SC-op75 An impossible invitation leaves a denial and no approval in the audit log.
      actions.length = 0;
      const invalid = [
        { userId: otherId, role: "Support", hours: 0 },
        { userId: otherId, role: "Support", hours: 8761 },
        { userId: otherId, role: "Support", hours: null },
        { userId: otherId, role: "Superuser", hours: 8 },
        { userId, role: "Owner", hours: 8 },
      ];
      for (const { userId: invited, role, hours } of invalid) {
        const refused = await requestOps(
          `mutation Invite($id: ID!, $role: String!, $hours: Int) {
            inviteOperator(userId: $id, role: $role, purpose: "Ticket 17", expiresInHours: $hours)
          }`,
          { id: platformUserId(invited), role, hours },
        );
        expect(refused.statusCode).toBe(403);
      }
      expect(actions).toEqual(
        invalid.map(() =>
          expect.objectContaining({ action: "operators.accessDenied", result: "DENIED" }),
        ),
      );
      expect((await fixture.pool.query("SELECT FROM iam.operator_invitation")).rowCount).toBe(0);
      // SC-op70 An old sign-in still reads the directory and cannot change anything.
      const age = (interval: string) =>
        fixture.pool.query(
          "UPDATE iam.auth_session SET created_at=now()-$2::interval WHERE user_id=$1 AND operator_session",
          [userId, interval],
        );
      await age("11 minutes");
      expect((await directory()).statusCode).toBe(200);
      const stale = await server.app.send({
        method: "POST",
        url: "/internal/ops/context",
        headers: {
          authorization: "Bearer " + grant.access_token,
          "x-ops-gateway": server.gatewayKey,
        },
        payload: { service: "operations", body: { query: "mutation { testSystemMail }" } },
      });
      expect(stale.statusCode).toBe(403);
      expect(stale.json()).toEqual({ error: "reauthentication_required" });
      await age("0 minutes");
      const account = await validation.validateAdminAccessToken(other.access_token);
      if (token.status !== "active" || account.status !== "active") {
        throw new Error("Missing grant");
      }
      const binding = (value: typeof token) => ({
        subject: value.userId,
        admittedAt: Date.now(),
        sessionId: value.sessionId,
        grant: {
          id: value.tokenFamilyId,
          expiresAt: Number(epochMicroseconds(value.expiresAt) / 1000n),
          scopes: value.scopes,
          expirySource: value.expirySource,
        },
      });
      const owner = {
        ...binding(token),
        mode: "OPERATOR",
        kind: "operator",
        roleEpoch: (await operatorProfile(fixture.db, userId))!.epoch,
      } as const;
      const recipient = { ...binding(account), mode: "TENANT", kind: "account" } as const;
      await expect(
        setPlatformBlock(manager, server.kernel.repository.user, owner, userId, true),
      ).rejects.toThrow("OPERATOR_ACCESS_DENIED");
      const permanent = { role: "Owner", purpose: "Second Owner", expiresInHours: null };
      const support = { role: "Support", purpose: "Ticket 17", expiresInHours: 8 };
      await expect(inviteOperator(manager, owner, userId, permanent)).rejects.toThrow();
      // SC-op73 Only an Owner may be permanent.
      await expect(
        inviteOperator(manager, owner, otherId, { ...support, expiresInHours: null }),
      ).rejects.toThrow("OPERATOR_ACCESS_DENIED");
      expect(await revokeOperator(manager, owner, otherId)).toBe(false);
      await inviteOperator(manager, owner, otherId, permanent);
      // SC-op68 A replacement worker sends the invitation with the original message ID.
      const [lease] = await claimSystemMail(fixture.db, 5);
      expect(await sendSystemMail(fixture.db, undefined, lease!)).toBe("retry");
      await recordSystemMail(fixture.db, lease!, "retry", 5);
      await fixture.pool.query("UPDATE iam.system_mail SET next_attempt_at = now() WHERE id=$1", [
        lease!.id,
      ]);
      const [retry] = await claimSystemMail(fixture.second, 5);
      expect(retry).toMatchObject({ id: lease!.id, attempt: 2, system: true });
      const sent: string[] = [];
      expect(
        await sendSystemMail(
          fixture.second,
          {
            send: async (message) => {
              expect(message.expiresAt).toMatch(/T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
              sent.push(message.reference);
            },
          },
          retry!,
        ),
      ).toBe("sent");
      expect(sent).toEqual([lease!.id]);
      await recordSystemMail(fixture.second, retry!, "sent", undefined);
      await recordSystemMail(fixture.db, lease!, "retry", 5);
      expect(
        (await fixture.pool.query("SELECT status FROM iam.system_mail WHERE id=$1", [lease!.id]))
          .rows[0].status,
      ).toBe("sent");
      const { rows } = await fixture.pool.query(
        "SELECT id FROM iam.operator_invitation WHERE user_id=$1",
        [otherId],
      );
      const accept = () => acceptOperatorInvitation(manager, recipient, rows[0].id);
      const results = await Promise.allSettled([accept(), accept()]);
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(await cancelOperatorInvitation(manager, owner, otherId)).toBe(false);
      await inviteOperator(manager, owner, otherId, support);
      const pending = await fixture.pool.query(
        "SELECT id FROM iam.operator_invitation WHERE user_id=$1",
        [otherId],
      );
      expect(await cancelOperatorInvitation(manager, owner, otherId)).toBe(true);
      await expect(
        acceptOperatorInvitation(manager, recipient, pending.rows[0].id),
      ).rejects.toThrow("OPERATOR_ACCESS_DENIED");
      expect(await operatorProfile(fixture.db, otherId)).toMatchObject({ role: "Owner" });
      // Model admission followed by a delay. A second grant on the very same device
      // must not replace the first grant even when no invalidation is delivered.
      expect(await validation.verifyWorkflowGrant(owner)).toBe(true);
      const alternate = await fixture.pool.query(
        `INSERT INTO iam.oauth_grant
        (realm_id,client_id,user_id,session_id,authorization_code_id,consent_id,resources,scopes,expires_at)
        SELECT realm_id,client_id,user_id,session_id,uuidv7()::text,consent_id,resources,scopes,expires_at
        FROM iam.oauth_grant WHERE id=$1 RETURNING id`,
        [token.tokenFamilyId],
      );
      await fixture.pool.query("UPDATE iam.oauth_grant SET revoked_at=now() WHERE id=$1", [
        token.tokenFamilyId,
      ]);
      await expect(revokeOperator(manager, owner, otherId)).rejects.toThrow(
        "OPERATOR_ACCESS_DENIED",
      );
      expect(await validation.verifyWorkflowGrant(owner)).toBe(false);
      expect((await submitProof(proof.token, proof.body)).statusCode).toBe(403);
      expect(
        await validation.verifyWorkflowGrant({
          ...owner,
          grant: { ...owner.grant, id: alternate.rows[0].id },
        }),
      ).toBe(true);
      expect(await operatorProfile(fixture.db, otherId)).toMatchObject({ role: "Owner" });
      const race = await Promise.allSettled([
        fixture.pool.query(
          "UPDATE iam.operator_assignment SET role='Support', role_epoch=DEFAULT, expires_at=now()+interval '1 day' WHERE user_id=$1",
          [userId],
        ),
        fixture.replicaPool.query("UPDATE iam.auth_user SET status='blocked' WHERE id=$1", [
          otherId,
        ]),
      ]);
      expect(race.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect((await validation.validateAdminAccessToken(first.access_token)).status).toBe("active");
    } finally {
      await server.close();
      await fixture.close();
    }
  });

  it("SC-op73 a temporary role ends with its sessions and cannot replace the last permanent Owner", async () => {
    const fixture = await realmDatabase(url!);
    const ops = {
      clientSecret: random(),
      callbackUrls: ["https://ops.example.test/api/auth/callback"],
    };
    const server = await realmHttp(fixture, { settings: { ...platformSettings(), ops } });
    try {
      const tenant = oauth(server.app, server.platform);
      const operator = oauth(server.app, {
        ...server.platform,
        base: "/auth/ops",
        clientId: "zaytra-ops",
        authorization: "Basic " + Buffer.from("zaytra-ops:" + ops.clientSecret).toString("base64"),
        resource: "urn:zaytra:ops",
        redirect: ops.callbackUrls[0]!,
      });
      const password = random();
      const email = "temporary@example.test";
      const owner = decodeJwt(
        (await tenant.signIn("permanent@example.test", password, true)).access_token,
      ).sub!;
      const temporary = decodeJwt((await tenant.signIn(email, password, true)).access_token).sub!;
      await fixture.pool.query("UPDATE iam.auth_user SET email_verified=true WHERE id=ANY($1)", [
        [owner, temporary],
      ]);
      await bootstrapOperator(iamTransactions(fixture.db), owner, "fixture");
      await fixture.pool.query(
        `INSERT INTO iam.operator_assignment (user_id,role,assigned_by,purpose,expires_at)
         VALUES ($1,'Owner',$2,'Incident 5',now()+interval '30 minutes')`,
        [temporary, owner],
      );
      await expect(
        fixture.pool.query("DELETE FROM iam.operator_assignment WHERE user_id=$1", [owner]),
      ).rejects.toThrow("LAST_OPERATOR_OWNER");
      const grant = await operator.signIn(email, password);
      const { rows } = await fixture.pool.query(
        `SELECT s.expires_at <= a.expires_at AS bounded FROM iam.auth_session s
         JOIN iam.operator_assignment a ON a.user_id=s.user_id WHERE s.operator_session`,
      );
      expect(rows).toEqual([{ bounded: true }]);
      await fixture.pool.query(
        "UPDATE iam.operator_assignment SET expires_at=now()-interval '1 second' WHERE user_id=$1",
        [temporary],
      );
      expect(await operatorProfile(fixture.db, temporary)).toBeNull();
      const refused = await server.app.send({
        method: "POST",
        url: "/internal/ops/context",
        headers: {
          authorization: "Bearer " + grant.access_token,
          "x-ops-gateway": server.gatewayKey,
        },
        payload: { service: "iam", body: { query: "{ currentOperator { role } }" } },
      });
      expect(refused.statusCode).toBe(401);
      const live = () =>
        fixture.db.select({ id: session.id }).from(session).where(sessionMode(true));
      expect(await live()).toEqual([]);
      // An update of a session whose assignment was replaced ends it.
      await fixture.pool.query(
        "UPDATE iam.operator_assignment SET role_epoch=DEFAULT, expires_at=now()+interval '1 day' WHERE user_id=$1",
        [temporary],
      );
      const extended = await fixture.pool.query(
        `UPDATE iam.auth_session SET expires_at=now()+interval '1 hour' WHERE operator_session
         RETURNING expires_at <= clock_timestamp() AS ended`,
      );
      expect(extended.rows).toEqual([{ ended: true }]);
    } finally {
      await server.close();
      await fixture.close();
    }
  });
});
