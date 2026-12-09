import { createHash, randomBytes } from "node:crypto";
import type { TransactionManager } from "@zaytra/service-runtime";
import { ReadOnly, Transactional } from "@zaytra/service-runtime";
import { and, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { assertApplicationId } from "../auth/AuthScope.js";
import type { Database } from "../infrastructure/db/database.js";
import { BaseRepository } from "./BaseRepository.js";
import {
  applicationAuthorizationContext,
  applicationHeadlessAccountTicket,
  applicationHeadlessSocialTicket,
  applicationSession,
  type ApplicationAuthorizationContext,
  type ApplicationHeadlessAccountTicket,
  type ApplicationHeadlessAccountTicketKind,
  type ApplicationHeadlessSocialTicket,
  type ApplicationHeadlessSocialTicketKind,
} from "./models/index.js";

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
    currentStep: z.enum(["login", "consent"]).default("login"),
    channel: z.enum(["hosted", "headless"]).default("hosted"),
    sessionId: z.string().min(1).max(512).nullable().optional(),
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
  id: string;
  userId: string;
  /** Raw Better Auth session token; it never leaves IAM. */
  token: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface CreatedApplicationAuthorizationContext {
  /** Raw value is returned once for the signed HttpOnly browser cookie. */
  opaqueId: string;
  context: ApplicationAuthorizationContext;
}

export class ApplicationAuthorizationContextRepository extends BaseRepository {
  constructor(db: Database, txManager: TransactionManager<Database>) {
    super(db, txManager);
  }

  @Transactional()
  async create(
    applicationId: string,
    input: CreateApplicationAuthorizationContextInput,
  ): Promise<CreatedApplicationAuthorizationContext> {
    assertApplicationId(applicationId);
    const value = authorizationContextInputSchema.parse(input);
    if (new Set(value.scopes).size !== value.scopes.length) {
      throw new Error("Authorization context scopes must be unique");
    }
    const opaqueId = randomBytes(32).toString("base64url");
    const id = hashValue(opaqueId);
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + 10 * 60 * 1000);
    const [context] = await this.connection
      .insert(applicationAuthorizationContext)
      .values({
        id,
        applicationId,
        clientId: value.clientId,
        redirectUriHash: hashValue(value.redirectUri),
        postLoginReturnPathHash: hashValue(value.postLoginReturnPath),
        state: value.state,
        nonce: value.nonce,
        codeChallenge: value.codeChallenge,
        codeChallengeMethod: value.codeChallengeMethod,
        scopes: value.scopes,
        resource: value.resource,
        currentStep: value.currentStep,
        channel: value.channel,
        sessionId: value.sessionId ?? null,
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
    applicationId: string,
    opaqueId: string,
  ): Promise<ApplicationAuthorizationContext | null> {
    assertApplicationId(applicationId);
    const [context] = await this.connection
      .select()
      .from(applicationAuthorizationContext)
      .where(
        and(
          eq(applicationAuthorizationContext.applicationId, applicationId),
          eq(applicationAuthorizationContext.id, hashValue(opaqueId)),
          isNull(applicationAuthorizationContext.consumedAt),
          gt(applicationAuthorizationContext.expiresAt, new Date()),
        ),
      )
      .limit(1);
    return context ?? null;
  }

  @Transactional()
  async consume(
    applicationId: string,
    opaqueId: string,
  ): Promise<ApplicationAuthorizationContext | null> {
    assertApplicationId(applicationId);
    const now = new Date();
    const [context] = await this.connection
      .update(applicationAuthorizationContext)
      .set({ consumedAt: now, updatedAt: now })
      .where(
        and(
          eq(applicationAuthorizationContext.applicationId, applicationId),
          eq(applicationAuthorizationContext.id, hashValue(opaqueId)),
          isNull(applicationAuthorizationContext.consumedAt),
          gt(applicationAuthorizationContext.expiresAt, now),
        ),
      )
      .returning();
    return context ?? null;
  }

  /**
   * Atomically consume a browser context and replace it with a fresh opaque id.
   * This is the fixation/one-time-CSRF boundary used after login attempts and
   * before consent. The browser never receives either database hash.
   */
  @Transactional()
  async rotate(
    applicationId: string,
    opaqueId: string,
    input: {
      currentStep: "login" | "consent";
      sessionId?: string | null;
    },
  ): Promise<CreatedApplicationAuthorizationContext | null> {
    assertApplicationId(applicationId);
    const now = new Date();
    const [previous] = await this.connection
      .update(applicationAuthorizationContext)
      .set({ consumedAt: now, updatedAt: now })
      .where(
        and(
          eq(applicationAuthorizationContext.applicationId, applicationId),
          eq(applicationAuthorizationContext.id, hashValue(opaqueId)),
          isNull(applicationAuthorizationContext.consumedAt),
          gt(applicationAuthorizationContext.expiresAt, now),
        ),
      )
      .returning();
    if (!previous) {
      return null;
    }

    const nextOpaqueId = randomBytes(32).toString("base64url");
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + 10 * 60 * 1000);
    const [context] = await this.connection
      .insert(applicationAuthorizationContext)
      .values({
        id: hashValue(nextOpaqueId),
        applicationId: previous.applicationId,
        clientId: previous.clientId,
        redirectUriHash: previous.redirectUriHash,
        postLoginReturnPathHash: previous.postLoginReturnPathHash,
        state: previous.state,
        nonce: previous.nonce,
        codeChallenge: previous.codeChallenge,
        codeChallengeMethod: previous.codeChallengeMethod,
        scopes: previous.scopes,
        resource: previous.resource,
        currentStep: input.currentStep,
        channel: previous.channel,
        failedAttempts: previous.failedAttempts,
        startedAt: previous.startedAt,
        sessionId: input.sessionId ?? previous.sessionId,
        createdAt,
        updatedAt: createdAt,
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
    applicationId: string,
    opaqueId: string,
    maxAttempts: number,
  ): Promise<{ failedAttempts: number; exhausted: boolean } | null> {
    assertApplicationId(applicationId);
    const now = new Date();
    const next = sql`${applicationAuthorizationContext.failedAttempts} + 1`;
    const [context] = await this.connection
      .update(applicationAuthorizationContext)
      .set({
        failedAttempts: next,
        consumedAt: sql`CASE WHEN ${next} >= ${maxAttempts} THEN ${now.toISOString()}::timestamptz ELSE NULL END`,
        updatedAt: now,
      })
      .where(
        and(
          eq(applicationAuthorizationContext.applicationId, applicationId),
          eq(applicationAuthorizationContext.id, hashValue(opaqueId)),
          isNull(applicationAuthorizationContext.consumedAt),
          gt(applicationAuthorizationContext.expiresAt, now),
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
    applicationId: string,
    input: {
      contextId: string;
      kind: ApplicationHeadlessSocialTicketKind;
      provider: string;
      ttlSeconds: number;
    },
  ): Promise<string> {
    assertApplicationId(applicationId);
    const opaque = randomBytes(32).toString("base64url");
    const createdAt = new Date();
    await this.connection.insert(applicationHeadlessSocialTicket).values({
      id: hashValue(opaque),
      applicationId,
      contextId: input.contextId,
      kind: input.kind,
      provider: input.provider,
      createdAt,
      expiresAt: new Date(createdAt.getTime() + input.ttlSeconds * 1_000),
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
    applicationId: string,
    opaque: string,
    kind: ApplicationHeadlessSocialTicketKind,
  ): Promise<ConsumedApplicationHeadlessSocialTicket | null> {
    assertApplicationId(applicationId);
    const now = new Date();
    const [ticket] = await this.connection
      .update(applicationHeadlessSocialTicket)
      .set({ consumedAt: now })
      .where(
        and(
          eq(applicationHeadlessSocialTicket.applicationId, applicationId),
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
      eq(applicationAuthorizationContext.applicationId, applicationId),
      eq(applicationAuthorizationContext.id, ticket.contextId),
      eq(applicationAuthorizationContext.channel, "headless"),
    ];
    if (kind === "launch") {
      const [context] = await this.connection
        .update(applicationAuthorizationContext)
        .set({ consumedAt: now, updatedAt: now })
        .where(
          and(
            ...conditions,
            isNull(applicationAuthorizationContext.consumedAt),
            gt(applicationAuthorizationContext.expiresAt, now),
          ),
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
    applicationId: string,
    input: {
      sessionId: string;
      userId: string;
      clientId: string;
      kind: ApplicationHeadlessAccountTicketKind;
      provider: string;
      returnUri: string;
      ttlSeconds: number;
    },
  ): Promise<string> {
    assertApplicationId(applicationId);
    const opaque = randomBytes(32).toString("base64url");
    const createdAt = new Date();
    await this.connection.insert(applicationHeadlessAccountTicket).values({
      id: hashValue(opaque),
      applicationId,
      sessionId: input.sessionId,
      userId: input.userId,
      clientId: input.clientId,
      kind: input.kind,
      provider: input.provider,
      returnUri: input.returnUri,
      createdAt,
      expiresAt: new Date(createdAt.getTime() + input.ttlSeconds * 1_000),
    });
    return opaque;
  }

  /** Atomically consume an account ticket; an expired or used ticket gives null. */
  @Transactional()
  async consumeAccountTicket(
    applicationId: string,
    opaque: string,
    kind: ApplicationHeadlessAccountTicketKind,
  ): Promise<ApplicationHeadlessAccountTicket | null> {
    assertApplicationId(applicationId);
    const now = new Date();
    const [ticket] = await this.connection
      .update(applicationHeadlessAccountTicket)
      .set({ consumedAt: now })
      .where(
        and(
          eq(applicationHeadlessAccountTicket.applicationId, applicationId),
          eq(applicationHeadlessAccountTicket.id, hashValue(opaque)),
          eq(applicationHeadlessAccountTicket.kind, kind),
          isNull(applicationHeadlessAccountTicket.consumedAt),
          gt(applicationHeadlessAccountTicket.expiresAt, now),
        ),
      )
      .returning();
    return ticket ?? null;
  }

  /** A live session of an application user, or null when it ended or expired. */
  @ReadOnly()
  async findSession(
    applicationId: string,
    sessionId: string,
  ): Promise<ApplicationHeadlessSession | null> {
    assertApplicationId(applicationId);
    const [session] = await this.connection
      .select({
        id: applicationSession.id,
        userId: applicationSession.userId,
        token: applicationSession.token,
        createdAt: applicationSession.createdAt,
        expiresAt: applicationSession.expiresAt,
      })
      .from(applicationSession)
      .where(
        and(
          eq(applicationSession.applicationId, applicationId),
          eq(applicationSession.id, sessionId),
          gt(applicationSession.expiresAt, new Date()),
        ),
      )
      .limit(1);
    return session ?? null;
  }

  @Transactional()
  async cleanup(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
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
    return rows.length + tickets.length;
  }
}

function hashValue(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("base64url");
}
