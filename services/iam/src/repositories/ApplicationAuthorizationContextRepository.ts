import { fromEpochMilliseconds, addMilliseconds, instantParam } from "@zaytra/drizzle-query";
import {
  AUTHORIZATION_CONTEXT_TTL_SECONDS,
  HEADLESS_TRANSACTION_MAX_LIFETIME_SECONDS,
} from "../auth/applicationAuthSessionPolicy.js";
import { sessionMode } from "./auth-session/lockSessions.js";
import { readGrantState } from "./ApplicationTokenValidationRepository.js";
import { liveStateReason } from "../services/ApplicationTokenValidationService.js";
import { platformBinding } from "../auth/platformBootstrap.js";
import { createApplicationResource } from "../auth/applicationAuthConfiguration.js";
import { session as applicationSession } from "./models/auth.js";
import { createHash, randomBytes } from "node:crypto";
import { ReadOnly, Transactional, type TransactionManager } from "@zaytra/service-runtime";
import { and, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { AuthRealm } from "../auth/AuthScope.js";
import type { Database } from "../infrastructure/db/database.js";
import { BaseRepository } from "./BaseRepository.js";
import {
  oauthGrant,
  authRealm,
  authUser,
  account,
  verification,
  applicationAuthorizationContext,
  applicationHeadlessAccountTicket,
  applicationHeadlessSocialTicket,
  type ApplicationAuthorizationContext,
  type ApplicationHeadlessAccountTicket,
  type ApplicationHeadlessAccountTicketKind,
  type ApplicationHeadlessSocialTicket,
  type ApplicationHeadlessSocialTicketKind,
} from "./models/index.js";

// Enforce both clocks at the conditional write, including a provider callback
// that starts before the absolute deadline and returns after it.
function contextWindow() {
  const context = applicationAuthorizationContext;
  return and(
    gt(context.expiresAt, sql`clock_timestamp()`),
    eq(context.channel, "headless"),
    sql`${context.startedAt} > clock_timestamp() - ${HEADLESS_TRANSACTION_MAX_LIFETIME_SECONDS} * interval '1 second'`,
  );
}

const authorizationContextInputSchema = z
  .object({
    clientId: z.string().min(1).max(512),
    redirectUri: z.string().url().max(2048),
    postLoginReturnPath: z.string().min(1).max(2048),
    state: z.string().min(16).max(2048),
    nonce: z.string().min(16).max(2048),
    codeChallenge: z.string().min(43).max(128),
    codeChallengeMethod: z.literal("S256"),
    scopes: z.array(z.string().min(1).max(256)).min(1).max(32),
    resource: z.string().min(1).max(2048),
    secretKeyVersion: z.number().int().positive(),
    channel: z.literal("headless"),
  })
  .strict();

export type CreateApplicationAuthorizationContextInput = z.input<
  typeof authorizationContextInputSchema
>;

export interface ConsumedApplicationHeadlessSocialTicket {
  ticket: ApplicationHeadlessSocialTicket;
  context: ApplicationAuthorizationContext;
}

/** Better Auth session of an application user, as the headless account API needs it. */
export interface ApplicationHeadlessSession {
  realmId: string;
  emailVerified: boolean;
  id: string;
  userId: string;
  /** Raw Better Auth session token; it never leaves IAM. */
  token: string;
  createdAt: string;
  expiresAt: string;
}

export interface CreatedApplicationAuthorizationContext {
  /** The client receives the opaque transaction id once. */
  opaqueId: string;
  context: ApplicationAuthorizationContext;
}

export class ApplicationAuthorizationContextRepository extends BaseRepository {
  constructor(db: Database, txManager: TransactionManager<Database>) {
    super(db, txManager);
  }

  @Transactional()
  async create(
    realm: AuthRealm,
    input: CreateApplicationAuthorizationContextInput,
  ): Promise<CreatedApplicationAuthorizationContext> {
    const value = authorizationContextInputSchema.parse(input);
    if (realm.kind === "platform") {
      const binding = platformBinding(realm);
      if (value.clientId !== binding.clientId || value.resource !== binding.resource) {
        throw new Error("Authorization context does not match the platform client");
      }
    }
    if (new Set(value.scopes).size !== value.scopes.length) {
      throw new Error("Authorization context scopes must be unique");
    }
    const opaqueId = randomBytes(32).toString("base64url");
    const id = hashValue(opaqueId);
    const createdAt = fromEpochMilliseconds(Date.now());
    const expiresAt = addMilliseconds(createdAt, AUTHORIZATION_CONTEXT_TTL_SECONDS * 1000);
    const [context] = await this.connection
      .insert(applicationAuthorizationContext)
      .values({
        id,
        realmId: realm.id,
        clientId: value.clientId,
        redirectUriHash: hashValue(value.redirectUri),
        postLoginReturnPathHash: hashValue(value.postLoginReturnPath),
        state: value.state,
        nonce: value.nonce,
        codeChallenge: value.codeChallenge,
        codeChallengeMethod: value.codeChallengeMethod,
        scopes: value.scopes,
        resource: value.resource,
        secretKeyVersion: value.secretKeyVersion,
        channel: value.channel,
        startedAt: createdAt,
        createdAt,
        updatedAt: createdAt,
        expiresAt,
      })
      .returning();
    if (!context) {
      throw new Error("Authorization context could not be created");
    }
    return { opaqueId, context };
  }

  @ReadOnly()
  async findActive(
    realm: AuthRealm,
    opaqueId: string,
  ): Promise<ApplicationAuthorizationContext | null> {
    const [context] = await this.connection
      .select()
      .from(applicationAuthorizationContext)
      .where(
        and(
          eq(applicationAuthorizationContext.realmId, realm.id),
          realm.kind === "platform"
            ? eq(applicationAuthorizationContext.clientId, platformBinding(realm).clientId)
            : undefined,
          eq(applicationAuthorizationContext.id, hashValue(opaqueId)),
          isNull(applicationAuthorizationContext.consumedAt),
          contextWindow(),
        ),
      )
      .limit(1);
    return context ?? null;
  }

  @Transactional()
  async consume(
    realm: AuthRealm,
    opaqueId: string,
  ): Promise<ApplicationAuthorizationContext | null> {
    const now = fromEpochMilliseconds(Date.now());
    const [context] = await this.connection
      .update(applicationAuthorizationContext)
      .set({ consumedAt: now, updatedAt: now })
      .where(
        and(
          eq(applicationAuthorizationContext.realmId, realm.id),
          realm.kind === "platform"
            ? eq(applicationAuthorizationContext.clientId, platformBinding(realm).clientId)
            : undefined,
          eq(applicationAuthorizationContext.id, hashValue(opaqueId)),
          isNull(applicationAuthorizationContext.consumedAt),
          contextWindow(),
        ),
      )
      .returning();
    return context ?? null;
  }

  @Transactional()
  async bindFactor(realm: AuthRealm, opaqueId: string, cookie: string) {
    const table = applicationAuthorizationContext;
    const [bound] = await this.connection
      .update(table)
      .set({ twoFactorCookie: cookie })
      .where(
        and(
          eq(table.realmId, realm.id),
          eq(table.id, hashValue(opaqueId)),
          isNull(table.consumedAt),
          contextWindow(),
        ),
      )
      .returning({ id: table.id });
    return !!bound;
  }

  /** Replace the transaction id once and preserve the original absolute deadline. */
  @Transactional()
  async rotate(
    realm: AuthRealm,
    opaqueId: string,
    preserveFactor = false,
  ): Promise<CreatedApplicationAuthorizationContext | null> {
    const now = fromEpochMilliseconds(Date.now());
    const [previous] = await this.connection
      .update(applicationAuthorizationContext)
      .set({ consumedAt: now, updatedAt: now })
      .where(
        and(
          eq(applicationAuthorizationContext.realmId, realm.id),
          realm.kind === "platform"
            ? eq(applicationAuthorizationContext.clientId, platformBinding(realm).clientId)
            : undefined,
          eq(applicationAuthorizationContext.id, hashValue(opaqueId)),
          isNull(applicationAuthorizationContext.consumedAt),
          contextWindow(),
        ),
      )
      .returning();
    if (!previous) {
      return null;
    }

    const nextOpaqueId = randomBytes(32).toString("base64url");
    const createdAt = now;
    const expiresAt = addMilliseconds(createdAt, AUTHORIZATION_CONTEXT_TTL_SECONDS * 1000);
    const [context] = await this.connection
      .insert(applicationAuthorizationContext)
      .values({
        id: hashValue(nextOpaqueId),
        realmId: previous.realmId,
        clientId: previous.clientId,
        redirectUriHash: previous.redirectUriHash,
        postLoginReturnPathHash: previous.postLoginReturnPathHash,
        state: previous.state,
        nonce: previous.nonce,
        codeChallenge: previous.codeChallenge,
        codeChallengeMethod: previous.codeChallengeMethod,
        scopes: previous.scopes,
        resource: previous.resource,
        secretKeyVersion: previous.secretKeyVersion,
        channel: previous.channel,
        twoFactorCookie: preserveFactor ? previous.twoFactorCookie : null,
        failedAttempts: previous.failedAttempts,
        startedAt: previous.startedAt,
        createdAt,
        updatedAt: now,
        expiresAt,
      })
      .returning();
    if (!context) {
      throw new Error("Authorization context could not be rotated");
    }
    return { opaqueId: nextOpaqueId, context };
  }

  /**
   * Atomically count a failed headless credential step. The context is
   * consumed in the same statement once `maxAttempts` is reached, so one
   * transaction cannot be used as an oracle.
   */
  @Transactional()
  async recordFailure(
    realm: AuthRealm,
    opaqueId: string,
    maxAttempts: number,
  ): Promise<{ failedAttempts: number; exhausted: boolean } | null> {
    const now = fromEpochMilliseconds(Date.now());
    const next = sql`${applicationAuthorizationContext.failedAttempts} + 1`;
    const [context] = await this.connection
      .update(applicationAuthorizationContext)
      .set({
        failedAttempts: next,
        consumedAt: sql`CASE WHEN ${next} >= ${maxAttempts} THEN ${instantParam(now)} ELSE NULL END`,
        updatedAt: now,
      })
      .where(
        and(
          eq(applicationAuthorizationContext.realmId, realm.id),
          realm.kind === "platform"
            ? eq(applicationAuthorizationContext.clientId, platformBinding(realm).clientId)
            : undefined,
          eq(applicationAuthorizationContext.id, hashValue(opaqueId)),
          isNull(applicationAuthorizationContext.consumedAt),
          contextWindow(),
        ),
      )
      .returning({ failedAttempts: applicationAuthorizationContext.failedAttempts });
    if (!context) {
      return null;
    }
    return {
      failedAttempts: context.failedAttempts,
      exhausted: context.failedAttempts >= maxAttempts,
    };
  }

  /** Issue a one-time opaque social ticket bound to an existing context row. */
  @Transactional()
  async createSocialTicket(
    realm: AuthRealm,
    input: {
      contextId: string;
      kind: ApplicationHeadlessSocialTicketKind;
      verifyUri?: string;
      provider: string;
      ttlSeconds: number;
    },
  ): Promise<string> {
    const opaque = randomBytes(32).toString("base64url");
    const createdAt = fromEpochMilliseconds(Date.now());
    await this.connection.insert(applicationHeadlessSocialTicket).values({
      id: hashValue(opaque),
      realmId: realm.id,
      contextId: input.contextId,
      kind: input.kind,
      provider: input.provider,
      verifyUri: input.verifyUri,
      createdAt,
      expiresAt: addMilliseconds(createdAt, input.ttlSeconds * 1_000),
    });
    return opaque;
  }

  /**
   * Atomically consume a social ticket and return the context it references.
   * For `launch` tickets the referenced context must still be active and is
   * consumed in the same transaction.
   */
  @Transactional()
  async consumeSocialTicket(
    realm: AuthRealm,
    opaque: string,
    kind: ApplicationHeadlessSocialTicketKind,
  ): Promise<ConsumedApplicationHeadlessSocialTicket | null> {
    const now = fromEpochMilliseconds(Date.now());
    const [ticket] = await this.connection
      .update(applicationHeadlessSocialTicket)
      .set({ consumedAt: now })
      .where(
        and(
          eq(applicationHeadlessSocialTicket.realmId, realm.id),
          eq(applicationHeadlessSocialTicket.id, hashValue(opaque)),
          eq(applicationHeadlessSocialTicket.kind, kind),
          isNull(applicationHeadlessSocialTicket.consumedAt),
          gt(applicationHeadlessSocialTicket.expiresAt, now),
        ),
      )
      .returning();
    if (!ticket) {
      return null;
    }
    const conditions = [
      eq(applicationAuthorizationContext.realmId, realm.id),
      realm.kind === "platform"
        ? eq(applicationAuthorizationContext.clientId, platformBinding(realm).clientId)
        : undefined,
      eq(applicationAuthorizationContext.id, ticket.contextId),
      eq(applicationAuthorizationContext.channel, "headless"),
    ];
    if (kind === "launch") {
      const [context] = await this.connection
        .update(applicationAuthorizationContext)
        .set({ consumedAt: now, updatedAt: now })
        .where(
          and(...conditions, isNull(applicationAuthorizationContext.consumedAt), contextWindow()),
        )
        .returning();
      return context ? { ticket, context } : null;
    }
    const [context] = await this.connection
      .select()
      .from(applicationAuthorizationContext)
      .where(and(...conditions))
      .limit(1);
    return context ? { ticket, context } : null;
  }

  /** Issue a one-time opaque account ticket bound to a live user session. */
  @Transactional()
  async createAccountTicket(
    realm: AuthRealm,
    input: {
      sessionId: string;
      userId: string;
      clientId: string;
      grantId: string;
      tokenExpiresAt: string;
      kind: ApplicationHeadlessAccountTicketKind;
      provider: string;
      returnUri: string;
      ttlSeconds: number;
    },
  ): Promise<string> {
    const opaque = randomBytes(32).toString("base64url");
    const createdAt = fromEpochMilliseconds(Date.now());
    await this.connection.insert(applicationHeadlessAccountTicket).values({
      id: hashValue(opaque),
      realmId: realm.id,
      sessionId: input.sessionId,
      userId: input.userId,
      grantId: input.grantId,
      tokenExpiresAt: input.tokenExpiresAt,
      clientId: input.clientId,
      kind: input.kind,
      provider: input.provider,
      returnUri: input.returnUri,
      createdAt,
      expiresAt: addMilliseconds(createdAt, input.ttlSeconds * 1_000),
    });
    return opaque;
  }

  /** Atomically consume an account ticket; an expired or used ticket gives null. */
  @Transactional()
  async consumeAccountTicket(
    realm: AuthRealm,
    opaque: string,
    kind: ApplicationHeadlessAccountTicketKind,
  ): Promise<ApplicationHeadlessAccountTicket | null> {
    const now = fromEpochMilliseconds(Date.now());
    const [ticket] = await this.connection
      .update(applicationHeadlessAccountTicket)
      .set({ consumedAt: now })
      .where(
        and(
          eq(applicationHeadlessAccountTicket.realmId, realm.id),
          eq(applicationHeadlessAccountTicket.id, hashValue(opaque)),
          eq(applicationHeadlessAccountTicket.kind, kind),
          isNull(applicationHeadlessAccountTicket.consumedAt),
          gt(applicationHeadlessAccountTicket.expiresAt, now),
        ),
      )
      .returning();
    if (!ticket || ticket.tokenExpiresAt <= now) {
      return null;
    }
    const state = await readGrantState(this.connection, {
      realm,
      sessionId: ticket.sessionId,
      userId: ticket.userId,
      clientId: ticket.clientId,
      tokenFamilyId: ticket.grantId,
      audience:
        realm.kind === "platform"
          ? platformBinding(realm).resource
          : createApplicationResource(realm.applicationId),
      now,
    });
    return !liveStateReason(state, fromEpochMilliseconds(Date.now())) &&
      state.scopes.includes("account.connections.write")
      ? ticket
      : null;
  }

  /** A live session of an application user, or null when it ended or expired. */
  @ReadOnly()
  async findSession(
    realm: AuthRealm,
    sessionId: string | { setupToken: string },
  ): Promise<ApplicationHeadlessSession | null> {
    const [session] = await this.connection
      .select({
        id: applicationSession.id,
        realmId: applicationSession.realmId,
        emailVerified: authUser.emailVerified,
        userId: applicationSession.userId,
        token: applicationSession.token,
        createdAt: applicationSession.createdAt,
        expiresAt: applicationSession.expiresAt,
      })
      .from(applicationSession)
      .innerJoin(
        authUser,
        and(
          eq(authUser.realmId, applicationSession.realmId),
          eq(authUser.id, applicationSession.userId),
        ),
      )
      .innerJoin(authRealm, eq(authRealm.id, applicationSession.realmId))
      .where(
        and(
          eq(applicationSession.realmId, realm.id),
          sessionMode(realm.kind === "platform" && realm.mode === "OPERATOR"),
          typeof sessionId === "string"
            ? eq(applicationSession.id, sessionId)
            : and(
                eq(applicationSession.token, sessionId.setupToken),
                eq(applicationSession.factorState, "setup"),
              ),
          gt(applicationSession.expiresAt, sql`clock_timestamp()`),
          eq(authUser.status, "active"),
          eq(authRealm.kind, realm.kind),
          eq(authRealm.enabled, true),
        ),
      )
      .limit(1);
    return session ?? null;
  }

  @ReadOnly()
  async hasConnection(realm: AuthRealm, userId: string, provider: string) {
    const [linked] = await this.connection
      .select({ id: account.id })
      .from(account)
      .innerJoin(
        authUser,
        and(eq(authUser.realmId, account.realmId), eq(authUser.id, account.userId)),
      )
      .where(
        and(
          eq(account.realmId, realm.id),
          eq(account.userId, userId),
          eq(authUser.status, "active"),
          eq(account.providerId, provider),
        ),
      )
      .limit(1);
    return !!linked;
  }

  @Transactional()
  async cleanup(now = fromEpochMilliseconds(Date.now())): Promise<number> {
    const cutoff = addMilliseconds(now, -86400000);
    const rows = await this.connection
      .delete(applicationAuthorizationContext)
      .where(
        or(
          lt(applicationAuthorizationContext.expiresAt, cutoff),
          lt(applicationAuthorizationContext.consumedAt, cutoff),
        ),
      )
      .returning({ id: applicationAuthorizationContext.id });
    const tickets = await this.connection
      .delete(applicationHeadlessAccountTicket)
      .where(
        or(
          lt(applicationHeadlessAccountTicket.expiresAt, cutoff),
          lt(applicationHeadlessAccountTicket.consumedAt, cutoff),
        ),
      )
      .returning({ id: applicationHeadlessAccountTicket.id });
    // A grant outlives every token issued under it. Retain the whole chain
    // through the replay window and remove it together via the grant FK.
    const expiredGrants = await this.connection
      .delete(oauthGrant)
      .where(lt(oauthGrant.expiresAt, cutoff))
      .returning({ id: oauthGrant.id });
    const expiredTickets = await this.connection
      .delete(verification)
      .where(lt(verification.expiresAt, cutoff))
      .returning({ id: verification.id });
    return rows.length + tickets.length + expiredGrants.length + expiredTickets.length;
  }
}

function hashValue(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("base64url");
}
