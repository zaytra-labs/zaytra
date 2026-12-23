import { alias } from "drizzle-orm/pg-core";
import {
  lockSessionOwner,
  lockSessions,
  lockSessionGrants,
  operatorAssigned,
  platformSessionAuthorized,
} from "./auth-session/lockSessions.js";
import { InvalidationScope, iamTags } from "@zaytra/cache";
import { SIGNING_KEY_GRACE_SECONDS } from "../auth/applicationAuthSessionPolicy.js";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { ReadOnly, Transactional, type TransactionManager } from "@zaytra/service-runtime";
import type { Database } from "../infrastructure/db/database.js";
import type { AuthRealm } from "../auth/AuthScope.js";
import { platformBinding } from "../auth/platformBootstrap.js";
import {
  APPLICATION_OAUTH_GRANT_TYPES,
  APPLICATION_OAUTH_PROTOCOL_POLICY_VERSION,
  APPLICATION_OAUTH_RESPONSE_TYPES,
  hasExactStringValues,
  readApplicationOAuthClientPolicyMetadata,
  oauthScopes,
} from "../auth/applicationOAuthPolicy.js";
import {
  session as applicationSession,
  jwks as applicationJwks,
  applicationOauthClient as clientTable,
  applicationOauthRefreshToken,
  applicationOauthAccessToken as access,
  applicationOauthConsent as consent,
  applicationOauthClientResource as bindingTable,
  applicationOauthResource as resourceTable,
  authRealm as authRealmTable,
  authConfiguration as authConfigurationTable,
  authUser as authUserTable,
  oauthGrant,
} from "./models/index.js";
import { BaseRepository } from "./BaseRepository.js";

export interface ApplicationTokenSigningKeyRecord {
  id: string;
  publicKey: string;
}

export interface ApplicationTokenLiveStateRecord {
  operatorEpoch?: number | null;
  consentId: string | null;
  clientActive: boolean;
  userActive: boolean;
  sessionExpiresAt: Date | null;
  tokenFamilyActive: boolean;
  grantExpiresAt: Date | null;
  scopes: readonly string[];
}

export interface ApplicationRefreshTokenRecord {
  id: string;
  realm: AuthRealm;
  clientId: string;
  userId: string;
  sessionId: string | null;
  referenceId: string | null;
  scopes: string[];
  resources: string[] | null;
  createdAt: Date;
  expiresAt: Date;
  revoked: Date | null;
}

export interface ApplicationTokenLiveStateInput {
  realm: AuthRealm;
  audience: string;
  clientId: string;
  userId: string;
  sessionId: string;
  tokenFamilyId: string;
  now?: Date;
}

// FOR SHARE OF requires unqualified relation names, including for tables in the iam schema.
const authRealm = alias(authRealmTable, "policy_realm");
const authConfiguration = alias(authConfigurationTable, "policy_configuration");
const authUser = alias(authUserTable, "grant_owner");
const client = alias(clientTable, "grant_client");
const binding = alias(bindingTable, "client_binding");
const resource = alias(resourceTable, "grant_resource");

/** Read the grant and its current authority in one snapshot. Account writes also lock this policy. */
export async function readGrantState(
  db: Database,
  input: ApplicationTokenLiveStateInput,
  lock: boolean | "policy" = false,
): Promise<ApplicationTokenLiveStateRecord> {
  const { realm, audience, sessionId, userId, clientId, tokenFamilyId, now } = input;
  const query = db
    .select({
      enabled: authRealm.enabled,
      userStatus: authUser.status,
      sessionExpiresAt: applicationSession.expiresAt,
      operatorEpoch: applicationSession.operatorEpoch,
      grantExpiresAt: oauthGrant.expiresAt,
      grantLive: sql<boolean>`${oauthGrant.expiresAt} > statement_timestamp()`,
      revoked: oauthGrant.revokedAt,
      clientDisabled: client.disabled,
      clientDeleted: client.deletedAt,
      clientProtocol: client.protocolPolicyVersion,
      metadata: client.metadata,
      pkce: client.requirePKCE,
      responseTypes: client.responseTypes,
      grantTypes: client.grantTypes,
      skip: client.skipConsent,
      public: client.public,
      scheme: client.tokenEndpointAuthMethod,
      grantScopes: oauthGrant.scopes,
      clientScopes: client.scopes,
      resourceScopes: resource.allowedScopes,
      consentId: oauthGrant.consentId,
      consentScopes: sql<string[] | null>`(SELECT c.scopes FROM ${consent} c
      WHERE c.realm_id=${oauthGrant.realmId} AND c.id=${oauthGrant.consentId}
        AND c.client_id=${oauthGrant.clientId} AND c.user_id=${oauthGrant.userId}
        AND (c.resources IS NULL OR ${audience}=ANY(c.resources)) ${lock ? sql`FOR SHARE` : sql``})`,
    })
    .from(oauthGrant)
    .innerJoin(authRealm, eq(authRealm.id, oauthGrant.realmId))
    .innerJoin(authConfiguration, eq(authConfiguration.realmId, authRealm.id))
    .innerJoin(
      authUser,
      and(eq(authUser.realmId, authRealm.id), eq(authUser.id, oauthGrant.userId)),
    )
    .leftJoin(
      applicationSession,
      and(
        eq(applicationSession.realmId, authRealm.id),
        eq(applicationSession.userId, authUser.id),
        eq(applicationSession.id, oauthGrant.sessionId),
        realm.kind === "platform" ? platformSessionAuthorized() : undefined,
        eq(
          applicationSession.operatorSession,
          realm.kind === "platform" && realm.mode === "OPERATOR",
        ),
        realm.kind === "platform" && realm.mode === "OPERATOR"
          ? operatorAssigned(authUser.id, applicationSession.operatorEpoch)
          : undefined,
        // A deadline already reached in PostgreSQL is final even when the IAM clock lags.
        gt(applicationSession.expiresAt, sql`statement_timestamp()`),
      ),
    )
    .innerJoin(
      client,
      and(eq(client.realmId, authRealm.id), eq(client.clientId, oauthGrant.clientId)),
    )
    .innerJoin(
      binding,
      and(
        eq(binding.realmId, authRealm.id),
        eq(binding.clientId, client.clientId),
        eq(binding.resourceId, client.resourceAudience),
      ),
    )
    .innerJoin(
      resource,
      and(eq(resource.realmId, authRealm.id), eq(resource.identifier, binding.resourceId)),
    )
    .where(
      and(
        eq(oauthGrant.realmId, realm.id),
        eq(oauthGrant.id, tokenFamilyId),
        eq(oauthGrant.clientId, clientId),
        eq(oauthGrant.userId, userId),
        or(eq(oauthGrant.sessionId, sessionId), isNull(oauthGrant.sessionId)),
        eq(authRealm.kind, realm.kind),
        realm.kind === "application"
          ? eq(authConfiguration.resource, audience)
          : eq(resource.identifier, platformBinding(realm).resource),
        eq(resource.identifier, audience),
        eq(resource.disabled, false),
        sql`${oauthGrant.resources}=ARRAY[${audience}]::text[]`,
        realm.kind === "platform"
          ? and(
              isNull(authRealm.applicationId),
              eq(client.clientId, platformBinding(realm).clientId),
            )
          : and(
              eq(authRealm.applicationId, realm.applicationId),
              sql`EXISTS (SELECT 1 FROM iam.application a JOIN iam.organization o ON o.id=a.organization_id
            WHERE a.id=${authRealm.applicationId} AND o.id=${realm.organizationId}
            AND a.deleted_at IS NULL AND o.deleted_at IS NULL AND NOT o.provisioning
            AND o.lifecycle_state='ACTIVE' AND NOT o.suspended
            AND NOT EXISTS (SELECT FROM iam.instance_settings WHERE maintenance))`,
            ),
      ),
    );
  // A deleted session leaves a nullable reference in history. Live authorization always
  // requires its expiry below. Writers already hold the owner's session lock.
  const [row] = await (lock
    ? query.for("share", {
        // A policy writer locks its own row before closing grants. Acquire locks
        // in the same order here, even when the planner starts with oauth_grant.
        of: [authRealm, authConfiguration, authUser, client, binding, resource],
      })
    : query);
  let lockedGrantActive = true;
  if (row && lock === true) {
    // Recheck after a possible wait on a policy writer. The caller already
    // owns the identity and sessions. Rotation takes its own FOR UPDATE lock.
    const [current] = await db
      .select({ id: oauthGrant.id })
      .from(oauthGrant)
      .where(
        and(
          eq(oauthGrant.realmId, realm.id),
          eq(oauthGrant.id, tokenFamilyId),
          eq(oauthGrant.clientId, clientId),
          eq(oauthGrant.userId, userId),
          eq(oauthGrant.sessionId, sessionId),
          isNull(oauthGrant.revokedAt),
          gt(oauthGrant.expiresAt, sql`clock_timestamp()`),
        ),
      )
      .for("share");
    lockedGrantActive = !!current;
  }
  if (!row) {
    return {
      consentId: null,
      clientActive: false,
      userActive: false,
      tokenFamilyActive: false,
      sessionExpiresAt: null,
      grantExpiresAt: null,
      scopes: [],
    };
  }
  const trusted = row.skip && !row.public && row.scheme === "client_secret_basic";
  let clientMatches = realm.kind === "platform" && trusted;
  if (realm.kind === "application") {
    try {
      const metadata = readApplicationOAuthClientPolicyMetadata(row.metadata ?? undefined, {
        applicationId: realm.applicationId,
        resource: audience,
      });
      clientMatches =
        metadata.clientId === clientId &&
        (row.public
          ? row.scheme === "none"
          : row.scheme === "client_secret_basic" || row.scheme === "client_secret_post");
    } catch {
      clientMatches = false;
    }
  }
  const consentValid = row.consentId !== null ? row.consentScopes !== null : row.skip;
  const scopes = oauthScopes(realm.kind).filter(
    (scope) =>
      row.clientScopes?.includes(scope) &&
      row.resourceScopes?.includes(scope) &&
      row.grantScopes.includes(scope) &&
      (!row.consentId || row.consentScopes?.includes(scope)) &&
      (!scope.startsWith("account.") || trusted),
  );
  return {
    consentId: row.consentId,
    clientActive:
      clientMatches &&
      row.enabled &&
      !row.clientDisabled &&
      !row.clientDeleted &&
      row.pkce &&
      row.clientProtocol === APPLICATION_OAUTH_PROTOCOL_POLICY_VERSION &&
      hasExactStringValues(row.grantTypes, APPLICATION_OAUTH_GRANT_TYPES) &&
      hasExactStringValues(row.responseTypes, APPLICATION_OAUTH_RESPONSE_TYPES) &&
      (realm.kind !== "platform" || trusted),
    userActive: row.userStatus === "active",
    sessionExpiresAt: row.sessionExpiresAt,
    operatorEpoch: row.operatorEpoch,
    grantExpiresAt: row.grantExpiresAt,
    tokenFamilyActive:
      lockedGrantActive &&
      !row.revoked &&
      row.grantLive &&
      (!now || row.grantExpiresAt > now) &&
      consentValid &&
      scopes.length > 0 &&
      scopes.length === row.grantScopes.length,
    scopes,
  };
}

export async function findSigningKey(
  db: Database,
  realm: AuthRealm,
  keyId: string,
): Promise<ApplicationTokenSigningKeyRecord | null> {
  if (!keyId || keyId.length > 512) {
    return null;
  }
  const [record] = await db
    .select({ id: applicationJwks.id, publicKey: applicationJwks.publicKey })
    .from(applicationJwks)
    .where(
      and(
        eq(applicationJwks.realmId, realm.id),
        eq(applicationJwks.id, keyId),
        or(
          isNull(applicationJwks.expiresAt),
          gt(applicationJwks.expiresAt, new Date(Date.now() - SIGNING_KEY_GRACE_SECONDS * 1000)),
        ),
      ),
    )
    .limit(1);
  return record ?? null;
}

export class ApplicationTokenValidationRepository extends BaseRepository {
  constructor(db: Database, txManager: TransactionManager<Database>) {
    super(db, txManager);
  }

  @ReadOnly()
  async findSigningKey(
    realm: AuthRealm,
    keyId: string,
  ): Promise<ApplicationTokenSigningKeyRecord | null> {
    return findSigningKey(this.connection, realm, keyId);
  }

  @ReadOnly()
  async readLiveState(
    input: ApplicationTokenLiveStateInput,
  ): Promise<ApplicationTokenLiveStateRecord> {
    return readGrantState(this.connection, input);
  }

  @ReadOnly()
  async findRefreshTokenByHash(
    realm: AuthRealm,
    tokenHash: string,
  ): Promise<ApplicationRefreshTokenRecord | null> {
    if (!tokenHash || tokenHash.length > 512) {
      return null;
    }
    const [record] = await this.connection
      .select({
        id: applicationOauthRefreshToken.id,
        clientId: applicationOauthRefreshToken.clientId,
        userId: applicationOauthRefreshToken.userId,
        sessionId: applicationOauthRefreshToken.sessionId,
        referenceId: applicationOauthRefreshToken.grantId,
        scopes: applicationOauthRefreshToken.scopes,
        resources: applicationOauthRefreshToken.resources,
        createdAt: applicationOauthRefreshToken.createdAt,
        expiresAt: applicationOauthRefreshToken.expiresAt,
        revoked: applicationOauthRefreshToken.revoked,
      })
      .from(applicationOauthRefreshToken)
      .where(
        and(
          eq(applicationOauthRefreshToken.realmId, realm.id),
          eq(applicationOauthRefreshToken.token, tokenHash),
          eq(applicationOauthRefreshToken.referenceId, realm.id),
        ),
      )
      .limit(1);
    return record ? { ...record, realm } : null;
  }

  /** IAM-only command for a grant without offline_access. The realm comes
   * from the owning command. Resolve its binding, then lock and match it again. */
  @Transactional()
  async revokeGrant(realm: AuthRealm, grantId: string): Promise<number> {
    const [grant] = await this.connection
      .select({
        userId: oauthGrant.userId,
        clientId: oauthGrant.clientId,
        sessionId: oauthGrant.sessionId,
      })
      .from(oauthGrant)
      .where(
        and(
          eq(oauthGrant.realmId, realm.id),
          eq(oauthGrant.id, grantId),
          isNull(oauthGrant.revokedAt),
        ),
      );
    if (!grant?.sessionId) {
      return 0;
    }
    return this.revokeTokenFamily({
      realm,
      ...grant,
      sessionId: grant.sessionId,
      tokenFamilyId: grantId,
      revokedAt: new Date(),
    });
  }

  @Transactional()
  async revokeTokenFamily(input: {
    realm: AuthRealm;
    clientId: string;
    userId: string;
    sessionId: string;
    tokenFamilyId: string;
    revokedAt: Date;
  }): Promise<number> {
    const owner = await lockSessionOwner(this.connection, {
      userId: input.userId,
      realmId: input.realm.id,
    });
    if (!owner) {
      return 0;
    }
    const [source] = await lockSessions(
      this.connection,
      owner,
      eq(applicationSession.id, input.sessionId),
    );
    if (!source) {
      return 0;
    }
    const grants = await this.connection
      .update(oauthGrant)
      .set({ revokedAt: input.revokedAt })
      .where(
        and(
          eq(oauthGrant.realmId, input.realm.id),
          eq(oauthGrant.clientId, input.clientId),
          eq(oauthGrant.userId, input.userId),
          eq(oauthGrant.sessionId, input.sessionId),
          eq(oauthGrant.id, input.tokenFamilyId),
          gt(oauthGrant.expiresAt, sql`clock_timestamp()`),
          isNull(oauthGrant.revokedAt),
        ),
      )
      .returning({ id: oauthGrant.id });
    if (grants.length !== 1) {
      return 0;
    }
    InvalidationScope.touch(iamTags.grant(input.tokenFamilyId));
    await this.connection
      .update(applicationOauthRefreshToken)
      .set({ revoked: input.revokedAt, endReason: "revoked" })
      .where(
        and(
          eq(applicationOauthRefreshToken.realmId, input.realm.id),
          eq(applicationOauthRefreshToken.clientId, input.clientId),
          eq(applicationOauthRefreshToken.userId, input.userId),
          eq(applicationOauthRefreshToken.sessionId, input.sessionId),
          eq(applicationOauthRefreshToken.grantId, input.tokenFamilyId),
          isNull(applicationOauthRefreshToken.revoked),
        ),
      )
      .returning({ id: applicationOauthRefreshToken.id });
    await this.connection
      .delete(access)
      .where(
        and(
          eq(access.realmId, input.realm.id),
          eq(access.grantId, input.tokenFamilyId),
          eq(access.userId, input.userId),
          eq(access.clientId, input.clientId),
          eq(access.sessionId, input.sessionId),
        ),
      );
    return grants.length;
  }

  @Transactional()
  async revokeSession(input: {
    realm: AuthRealm;
    userId: string;
    sessionId: string;
    revokedAt: Date;
  }): Promise<boolean> {
    const owner = await lockSessionOwner(this.connection, {
      userId: input.userId,
      realmId: input.realm.id,
    });
    if (!owner) {
      return false;
    }
    const [source] = await lockSessions(
      this.connection,
      owner,
      eq(applicationSession.id, input.sessionId),
    );
    if (!source) {
      return false;
    }
    await lockSessionGrants(this.connection, owner, [source.id]);
    const rows = await this.connection
      .delete(applicationSession)
      .where(
        and(
          eq(applicationSession.realmId, input.realm.id),
          eq(applicationSession.userId, input.userId),
          eq(applicationSession.id, input.sessionId),
        ),
      )
      .returning({ id: applicationSession.id });
    if (rows.length) {
      InvalidationScope.touch(iamTags.session(input.sessionId));
    }
    return rows.length === 1;
  }
}
