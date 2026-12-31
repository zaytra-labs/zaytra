import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { recordAuthEffect, rejectAuthAttempt } from "./ApplicationAuthAuditService.js";
import { Logger } from "@nestjs/common";
import type { AccountSubject } from "../auth/accountCommands.js";
import { readGrantState } from "../repositories/ApplicationTokenValidationRepository.js";
import { lockOperatorChanges } from "../repositories/user/operatorAccess.js";
import { lockSessions } from "../repositories/auth-session/lockSessions.js";
import { liveStateReason } from "./ApplicationTokenValidationService.js";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { AuthDeliveryPort } from "./AuthDeliveryPort.js";
import { closeSessions } from "../repositories/AuthAccountRepository.js";
import { z } from "zod";
import { iamTransactions, type Database } from "../infrastructure/db/database.js";
import { authUser, platformRealmId, verification } from "../repositories/models/auth.js";

export class PlatformVerificationUnavailable extends Error {}
type Identity = typeof authUser.$inferSelect;
const digest = (token: string) =>
  "platform-email:" + createHash("sha256").update(token).digest("base64url");
const addressSchema = z.string().trim().email().max(254).toLowerCase();

/** Platform mail has no organization or project dependency. */
export class PlatformEmailVerification {
  constructor(
    private readonly db: Database,
    readonly required: boolean,
    private readonly delivery?: AuthDeliveryPort,
  ) {
    if (required && !delivery) {
      throw new Error("Mandatory platform verification requires system SMTP");
    }
  }

  get available() {
    return Boolean(this.delivery);
  }

  async request(address: string) {
    const email = addressSchema.safeParse(address);
    if (!this.available || !email.success) {
      return;
    }
    const manager = iamTransactions(this.db);
    await manager
      .run(async () => {
        const tx = manager.getConnection();
        const [identity] = await tx
          .select()
          .from(authUser)
          .where(
            and(
              eq(authUser.realmId, platformRealmId),
              eq(authUser.email, email.data),
              eq(authUser.emailVerified, false),
              eq(authUser.status, "active"),
            ),
          )
          .for("update");
        if (!identity) {
          return;
        }
        const [recent] = await tx
          .select({ id: verification.id })
          .from(verification)
          .where(
            and(
              eq(verification.realmId, identity.realmId),
              eq(verification.userId, identity.id),
              eq(verification.purpose, "verify"),
              gt(verification.createdAt, fromEpochMilliseconds(Date.now() - 60000)),
            ),
          );
        if (recent) {
          return;
        }
        return this.prepare(tx, identity, identity.email);
      })
      .catch((error) => {
        if (!(error instanceof PlatformVerificationUnavailable)) {
          throw error;
        }
        rejectAuthAttempt("delivery_unavailable");
        Logger.warn("Could not queue platform email verification", PlatformEmailVerification.name);
      });
  }

  /** Issue under the identity lock. The caller sends only after commit. */
  async prepare(tx: Database, identity: Identity, inputAddress: string, sessionId?: string) {
    const address = addressSchema.parse(inputAddress);
    const delivery = this.delivery;
    if (!delivery) {
      throw new Error("Platform mail unavailable");
    }
    const token = randomBytes(32).toString("base64url");
    const identifier = digest(token);
    const purpose = sessionId ? "change" : "verify";
    await tx
      .delete(verification)
      .where(
        and(
          eq(verification.realmId, identity.realmId),
          eq(verification.userId, identity.id),
          eq(verification.purpose, purpose),
        ),
      );
    if (sessionId) {
      await tx.update(authUser).set({ pendingEmail: address }).where(eq(authUser.id, identity.id));
    }
    const [ticket] = await tx
      .insert(verification)
      .values({
        id: sql`uuidv7()::text`,
        realmId: identity.realmId,
        identifier,
        userId: identity.id,
        purpose,
        address,
        sessionId,
        credentialsVersion: identity.credentialsVersion,
        value: identity.email,
        expiresAt: fromEpochMilliseconds(Date.now() + 900000),
      })
      .returning();
    if (!ticket) {
      throw new PlatformVerificationUnavailable();
    }
    try {
      await delivery.enqueue(tx, {
        realm: { kind: "platform", id: identity.realmId },
        purpose,
        locale: "en",
        recipient: address,
        secret: token,
        verification: ticket,
      });
    } catch {
      throw new PlatformVerificationUnavailable();
    }
  }

  async confirm(token: string, subject?: AccountSubject): Promise<boolean> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      return false;
    }
    const manager = iamTransactions(this.db);
    try {
      return await manager.run(async () => {
        const tx = manager.getConnection();
        const [ticket] = await tx
          .select()
          .from(verification)
          .where(
            and(
              eq(verification.realmId, platformRealmId),
              eq(verification.identifier, digest(token)),
              isNull(verification.consumedAt),
            ),
          );
        if (
          !ticket?.userId ||
          !ticket.address ||
          !ticket.purpose ||
          !["change", "verify"].includes(ticket.purpose)
        ) {
          return false;
        }
        // The identity guard updates operator_state. Match the lock order of role and status changes.
        await lockOperatorChanges(tx);
        const [identity] = await tx
          .select()
          .from(authUser)
          .where(
            and(
              eq(authUser.id, ticket.userId),
              eq(authUser.realmId, ticket.realmId),
              eq(authUser.status, "active"),
            ),
          )
          .for("update");
        if (
          !identity ||
          identity.email !== ticket.value ||
          identity.credentialsVersion !== ticket.credentialsVersion
        ) {
          return false;
        }
        const change = ticket.purpose === "change";
        if (change) {
          const source = subject?.grant;
          if (
            !source ||
            source.userId !== ticket.userId ||
            ticket.sessionId !== source.sessionId ||
            ticket.address !== identity.pendingEmail
          ) {
            return false;
          }
          const devices = await lockSessions(tx, {
            userId: identity.id,
            realmId: identity.realmId,
          });
          if (
            !devices.some(
              (row) =>
                row.id === source.sessionId && row.expiresAt > fromEpochMilliseconds(Date.now()),
            )
          ) {
            return false;
          }
          const grant = source;
          if (
            grant.realm.kind !== "platform" ||
            grant.realm.id !== identity.realmId ||
            !grant.scopes.includes("account.credentials.write")
          ) {
            return false;
          }
          const state = await readGrantState(
            tx,
            { ...grant, now: fromEpochMilliseconds(Date.now()) },
            true,
          );
          if (
            liveStateReason(state, fromEpochMilliseconds(Date.now())) ||
            grant.expiresAt <= fromEpochMilliseconds(Date.now()) ||
            !grant.scopes.every((scope) => state.scopes.includes(scope))
          ) {
            return false;
          }
        } else if (identity.email !== ticket.address || identity.emailVerified) {
          return false;
        }
        const [consumed] = await tx
          .delete(verification)
          .where(
            and(
              eq(verification.id, ticket.id),
              eq(verification.realmId, identity.realmId),
              gt(verification.expiresAt, fromEpochMilliseconds(Date.now())),
            ),
          )
          .returning({ id: verification.id });
        if (!consumed) {
          return false;
        }
        await tx
          .update(authUser)
          .set({
            emailVerified: true,
            updatedAt: fromEpochMilliseconds(Date.now()),
            ...(change
              ? {
                  email: ticket.address,
                  pendingEmail: null,
                  credentialsVersion: identity.credentialsVersion + 1,
                }
              : {}),
          })
          .where(eq(authUser.id, identity.id));
        if (change && ticket.sessionId) {
          const ended = await closeSessions(
            tx,
            { realmId: identity.realmId, userId: identity.id, sessionId: ticket.sessionId },
            "others",
          );
          await recordAuthEffect(tx, identity.realmId, "sessions_closed", identity.id, {
            affected: ended,
          });
          await tx
            .delete(verification)
            .where(
              and(eq(verification.realmId, identity.realmId), eq(verification.userId, identity.id)),
            );
        }
        await recordAuthEffect(tx, identity.realmId, "account_changed", identity.id);

        return true;
      });
    } catch (error) {
      const cause = error as { code?: string; cause?: { code?: string } };
      if (cause.code === "23505" || cause.cause?.code === "23505") {
        return false;
      }
      throw error;
    }
  }
}
