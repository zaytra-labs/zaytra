import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { claimSystemMail, sendSystemMail, recordSystemMail } from "./SystemMail.js";
import { v7 as uuidv7 } from "uuid";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { CompactEncrypt, importJWK } from "jose";
import { z } from "zod";
import type { Notifications } from "@zaytra/broker-contracts";
import type { Logger, ServiceBroker } from "@zaytra/service-runtime";
import type { AuthRealm } from "../auth/AuthScope.js";
import { emailAddress, phoneNumber, otpCode } from "../auth/authMethods.js";
import { iamTransactions, type Database } from "../infrastructure/db/database.js";
import {
  PlatformMailRejected,
  type PlatformDeliveryAdapter,
} from "../infrastructure/notifications/PlatformDeliveryAdapter.js";
import {
  notificationKey,
  type ApplicationDeliveryAdapter,
} from "../infrastructure/notifications/ApplicationDeliveryAdapter.js";
import {
  authDelivery as outbox,
  verification,
  authRealm,
  authUser,
  session,
} from "../repositories/models/index.js";
import { authPayloadContext, type ApplicationAuthKeyring } from "./ApplicationAuthKeyring.js";
import type { AuthDeliveryPort, AuthDeliveryRequest } from "./AuthDeliveryPort.js";
import type {
  AttemptOutcome,
  DeliveryAttempt,
} from "../workflows/auth-delivery/dto/DeliveryAttempt.js";

const retrySeconds = [5, 20, 60, 180];
const maxAttempts = retrySeconds.length + 1;
const encoder = new TextEncoder();
const payload = z
  .object({
    recipient: z.string(),
    locale: z.string(),
    secret: z.string().min(1),
    purpose: z.string(),
    projectId: z.string().uuid().nullable(),
    organizationId: z.string().uuid().nullable(),
    applicationId: z.string().uuid().nullable(),
    verificationId: z.string(),
    expiresAt: z.string(),
  })
  .strict();

/**
 * The database is the durable handoff. The scheduler sees only committed work, and
 * the workflow gets only the row id and lease generation. No secret is a step result.
 */
export class DurableAuthDelivery implements AuthDeliveryPort {
  constructor(
    private readonly db: Database,
    private readonly keyring: ApplicationAuthKeyring,
    private readonly platform: PlatformDeliveryAdapter | undefined,
    private readonly application: ApplicationDeliveryAdapter,
    private readonly logger: Logger,
  ) {}

  async available(realm: AuthRealm, channel: "email" | "sms") {
    return realm.kind === "platform"
      ? channel === "email" && !!this.platform
      : this.application.available(realm, channel);
  }

  async enqueue(tx: Database, request: AuthDeliveryRequest) {
    const { realm, purpose, verification: ticket, locale, secret } = request;
    const recipient = (purpose === "phone_otp" ? phoneNumber : emailAddress).parse(
      request.recipient,
    );
    if (purpose === "phone_otp" || purpose === "email_otp") {
      otpCode.parse(secret);
    }
    const sender = realm.kind === "application" ? await this.application.sender(realm) : null;
    if (
      ticket.realmId !== realm.id ||
      ticket.expiresAt <= fromEpochMilliseconds(Date.now()) ||
      (realm.kind === "platform" ? !this.platform || purpose === "phone_otp" : !sender)
    ) {
      throw new Error("Authentication delivery unavailable");
    }
    const id = uuidv7();
    const projectId = sender?.projectId ?? null;
    const value = payload.parse({
      recipient,
      locale,
      secret,
      purpose,
      projectId,
      organizationId: sender?.organizationId ?? null,
      applicationId: sender?.applicationId ?? null,
      verificationId: ticket.id,
      expiresAt: ticket.expiresAt,
    });
    const envelope = this.keyring.encrypt(
      JSON.stringify(value),
      authPayloadContext("delivery", realm.id, id),
    );
    await tx.insert(outbox).values({
      id,
      realmId: realm.id,
      verificationId: ticket.id,
      purpose,
      projectId,
      envelope,
      keyVersion: this.keyring.activeVersion,
      expiresAt: ticket.expiresAt,
    });
  }

  /** Claim with a bounded lease. A stopped replica or failed DBOS start cannot strand an email. */
  async dispatch(broker: Pick<ServiceBroker, "startWorkflow">) {
    await this.expire();
    const claimed = await this.db.execute<DeliveryAttempt & Record<string, unknown>>(sql`
      WITH due AS (
        SELECT id FROM iam.auth_delivery WHERE forwarded_at IS NULL AND next_attempt_at<=now()
          AND expires_at>now() AND attempts<${maxAttempts}
        ORDER BY next_attempt_at,id LIMIT 32 FOR UPDATE SKIP LOCKED
      ) UPDATE iam.auth_delivery d SET attempts=d.attempts+1,next_attempt_at=now()+interval '60 seconds'
        FROM due WHERE d.id=due.id RETURNING d.id,d.attempts AS attempt`);
    await Promise.all(
      [...claimed.rows, ...(await claimSystemMail(this.db, maxAttempts))].map(async (input) => {
        const { id, attempt } = input;
        try {
          await broker.startWorkflow("iam.authDelivery", input, {
            source: "content",
            resourceId: id,
            operation: "authDelivery",
            content: input,
          });
        } catch {
          // A lost response cannot tell us whether the worker already holds this lease.
          // Let dispatch/expire reclaim it only at its original deadline.
          this.logger.warn({ id, attempt }, "Authentication delivery workflow start unconfirmed");
        }
      }),
    );
  }

  /** Called only by the non-durable transport step. Recheck the proof on every send. */
  async send(input: DeliveryAttempt): Promise<AttemptOutcome> {
    try {
      if (input.system) {
        return await sendSystemMail(this.db, this.platform, input);
      }
      const current = await this.open(input.id);
      if (!current || current.row.attempts !== input.attempt || current.row.forwardedAt) {
        return "cancelled";
      }
      const { realm, row, value } = current;
      const message = {
        reference: row.id,
        recipient: value.recipient,
        locale: value.locale,
        expiresAt: row.expiresAt,
      };
      if (realm.kind === "platform") {
        if (!this.platform || row.purpose === "phone_otp" || row.projectId) {
          return "cancelled";
        }
        await this.platform.send({ ...message, purpose: row.purpose, secret: value.secret });
        return "sent";
      }
      if (!row.projectId) {
        return "cancelled";
      }
      const sent = await this.application.send(realm, {
        ...message,
        purpose: row.purpose,
        projectId: row.projectId,
      });
      return sent ? "forwarded" : "cancelled";
    } catch (error) {
      this.logger.warn(
        { id: input.id, attempt: input.attempt },
        "Authentication delivery attempt failed",
      );
      if (error instanceof PlatformMailRejected) {
        return input.system ? "failed" : "cancelled";
      }
      return "retry";
    }
  }

  async record(input: DeliveryAttempt, outcome: AttemptOutcome) {
    const manager = iamTransactions(this.db);
    await manager.run(async () => {
      const tx = manager.getConnection();
      if (input.system) {
        return recordSystemMail(tx, input, outcome, retrySeconds[input.attempt - 1]);
      }
      const matches = and(
        eq(outbox.id, input.id),
        eq(outbox.attempts, input.attempt),
        isNull(outbox.forwardedAt),
      );
      if (outcome === "forwarded") {
        await tx
          .update(outbox)
          .set({ forwardedAt: fromEpochMilliseconds(Date.now()) })
          .where(matches);
        return;
      }
      const delay = retrySeconds[input.attempt - 1];
      if (outcome === "retry" && delay) {
        const nextAttemptAt = fromEpochMilliseconds(Date.now() + delay * 1000);
        const [scheduled] = await tx
          .update(outbox)
          .set({ nextAttemptAt })
          .where(and(matches, gt(outbox.expiresAt, nextAttemptAt)))
          .returning({ id: outbox.id });
        if (scheduled) {
          return;
        }
      }
      const [ended] = await tx
        .delete(outbox)
        .where(matches)
        .returning({ verificationId: outbox.verificationId });
      if (ended && outcome !== "sent") {
        this.logger.warn(
          { id: input.id, attempt: input.attempt, outcome },
          "Authentication delivery closed without sending",
        );
        await this.cancel(tx, ended.verificationId);
      }
    });
  }

  /** Notifications admits exactly one delivery from the materialized project, channel and recipient. */
  async bind(binding: Notifications.NotificationContentBinding) {
    if (!(await this.authorized(binding, false))) {
      return false;
    }
    const [bound] = await this.db
      .update(outbox)
      .set({ deliveryId: binding.deliveryId, forwardedAt: fromEpochMilliseconds(Date.now()) })
      .where(
        and(
          eq(outbox.id, binding.reference),
          gt(outbox.expiresAt, fromEpochMilliseconds(Date.now())),
          or(isNull(outbox.deliveryId), eq(outbox.deliveryId, binding.deliveryId)),
        ),
      )
      .returning({ id: outbox.id });
    return !!bound;
  }

  /** The Apps host owns the ephemeral private key. The broker only carries ciphertext. */
  async seal(input: Notifications.SealNotificationContent): Promise<string | null> {
    const current = await this.authorized(input, true);
    if (!current) {
      return null;
    }
    const key = await importJWK(input.publicKey, "ECDH-ES");
    const secret = encoder.encode(current.value.secret);
    try {
      return await new CompactEncrypt(secret)
        .setProtectedHeader({
          alg: "ECDH-ES",
          enc: "A256GCM",
          kid: input.deliveryId + ":" + input.installationId,
        })
        .encrypt(key);
    } finally {
      secret.fill(0);
    }
  }

  async finish(input: {
    reference: string;
    projectId: string;
    deliveryId?: string;
    delivered: boolean;
  }) {
    const manager = iamTransactions(this.db);
    await manager.run(async () => {
      const tx = manager.getConnection();
      const [ended] = await tx
        .delete(outbox)
        .where(
          and(
            eq(outbox.id, input.reference),
            eq(outbox.projectId, input.projectId),
            input.deliveryId === undefined
              ? isNull(outbox.deliveryId)
              : eq(outbox.deliveryId, input.deliveryId),
          ),
        )
        .returning({ verificationId: outbox.verificationId });
      if (ended && !input.delivered) {
        await this.cancel(tx, ended.verificationId);
      }
    });
  }

  private async authorized(binding: Notifications.NotificationContentBinding, bound: boolean) {
    const current = await this.open(binding.reference);
    if (!current) {
      return null;
    }
    const { realm, row, value } = current;
    if (
      realm.kind !== "application" ||
      realm.id !== binding.realmId ||
      realm.applicationId !== binding.applicationId ||
      realm.organizationId !== binding.organizationId ||
      row.projectId !== binding.projectId ||
      row.purpose !== binding.purpose ||
      row.expiresAt !== binding.expiresAt ||
      value.recipient !== binding.recipient ||
      notificationKey(row.purpose) !== binding.notificationKey ||
      (row.purpose === "phone_otp" ? "SMS" : "EMAIL") !== binding.channel ||
      (bound && row.deliveryId !== binding.deliveryId) ||
      (await this.application.sender(realm))?.projectId !== row.projectId
    ) {
      return null;
    }
    return current;
  }

  private async open(id: string) {
    const [message] = await this.db
      .select({
        row: outbox,
        kind: authRealm.kind,
        applicationId: authRealm.applicationId,
        ticket: verification,
      })
      .from(outbox)
      .innerJoin(authRealm, eq(authRealm.id, outbox.realmId))
      .innerJoin(
        verification,
        and(eq(verification.realmId, outbox.realmId), eq(verification.id, outbox.verificationId)),
      )
      .where(
        and(
          eq(outbox.id, id),
          eq(authRealm.enabled, true),
          isNull(verification.consumedAt),
          gt(outbox.expiresAt, sql`clock_timestamp()`),
          eq(verification.expiresAt, outbox.expiresAt),
        ),
      );
    if (!message) {
      return null;
    }
    const { row, kind, applicationId, ticket } = message;
    const value = payload.parse(
      JSON.parse(
        this.keyring.decrypt(row.envelope, authPayloadContext("delivery", row.realmId, id)),
      ),
    );
    if (
      value.projectId !== row.projectId ||
      value.applicationId !== applicationId ||
      value.purpose !== row.purpose ||
      value.verificationId !== ticket.id ||
      value.expiresAt !== row.expiresAt
    ) {
      return null;
    }
    const otp = row.purpose === "phone_otp" || row.purpose === "email_otp";
    if (
      ticket.purpose !== row.purpose ||
      ticket.address !== value.recipient ||
      (!otp && !ticket.userId)
    ) {
      return null;
    }
    if (ticket.userId) {
      const [owner] = await this.db
        .select({
          email: authUser.email,
          phone: authUser.phoneNumber,
          pending: authUser.pendingEmail,
          verified: authUser.emailVerified,
        })
        .from(authUser)
        .where(
          and(
            eq(authUser.id, ticket.userId),
            eq(authUser.realmId, row.realmId),
            eq(authUser.status, "active"),
            eq(authUser.credentialsVersion, ticket.credentialsVersion!),
          ),
        );
      if (!owner) {
        return null;
      }
      if (row.purpose === "change") {
        if (
          !ticket.sessionId ||
          ticket.value !== owner.email ||
          owner.pending !== value.recipient
        ) {
          return null;
        }
        const [live] = await this.db
          .select({ id: session.id })
          .from(session)
          .where(
            and(
              eq(session.realmId, row.realmId),
              eq(session.userId, ticket.userId),
              eq(session.id, ticket.sessionId),
              gt(session.expiresAt, fromEpochMilliseconds(Date.now())),
            ),
          );
        if (!live) {
          return null;
        }
      } else if (
        (row.purpose === "phone_otp" ? owner.phone : owner.email) !== value.recipient ||
        (row.purpose === "verify" && owner.verified)
      ) {
        return null;
      }
    }
    const realm: AuthRealm =
      kind === "platform"
        ? { id: row.realmId, kind }
        : {
            id: row.realmId,
            kind,
            applicationId: applicationId!,
            organizationId: value.organizationId!,
          };
    return { realm, row, value };
  }

  private async cancel(tx: Database, id: string) {
    const [proof] = await tx.delete(verification).where(eq(verification.id, id)).returning({
      userId: verification.userId,
      realmId: verification.realmId,
      address: verification.address,
      purpose: verification.purpose,
    });
    if (proof?.purpose === "change" && proof.userId && proof.address) {
      await tx
        .update(authUser)
        .set({ pendingEmail: null })
        .where(
          and(
            eq(authUser.id, proof.userId),
            eq(authUser.realmId, proof.realmId),
            eq(authUser.pendingEmail, proof.address),
          ),
        );
    }
  }

  async expire() {
    const manager = iamTransactions(this.db);
    await manager.run(async () => {
      const tx = manager.getConnection();
      // A late completion of the last attempt can still acknowledge a live proof.
      // Lock that lease until cancellation, skipping attempts being acknowledged.
      const abandoned = await tx.execute<{ id: string }>(sql`
        SELECT verification_id AS id FROM iam.auth_delivery
        WHERE attempts>=${maxAttempts} AND forwarded_at IS NULL AND next_attempt_at<=now()
          AND expires_at>now()
        ORDER BY next_attempt_at,id LIMIT 100 FOR UPDATE SKIP LOCKED`);
      for (const row of abandoned.rows) {
        this.logger.warn("Authentication delivery exhausted its dispatch leases");
        await this.cancel(tx, row.id);
      }
      // Successful sends no longer have an outbox row. Expire their proofs too.
      const expired = await tx.execute<{ id: string }>(sql`
        SELECT id FROM iam.auth_verification
        WHERE expires_at<=now() AND purpose IS NOT NULL
        ORDER BY expires_at,id LIMIT 100 FOR UPDATE SKIP LOCKED`);
      for (const row of expired.rows) {
        await this.cancel(tx, row.id);
      }
    });
  }
}
