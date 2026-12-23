import type { WorkflowAuthorizationContext } from "@zaytra/service-runtime";
import { auditRevocation } from "./ApplicationAuthAuditService.js";
import { tokenKey } from "../auth/tokenKey.js";
import { accessClaims, MAX_TOKEN_BYTES, verifyRealmJwt } from "../auth/verifyRealmJwt.js";
import { realmBasePath, type AuthRealm } from "../auth/AuthScope.js";
import { ADMIN_RESOURCE, OPS_RESOURCE, platformBinding } from "../auth/platformBootstrap.js";
import { createApplicationResource } from "../auth/applicationAuthConfiguration.js";
import { oauthScopes } from "../auth/applicationOAuthPolicy.js";
import type {
  ApplicationAuthLiveStateInvalidationBus,
  ApplicationAuthLiveStateInvalidationEvent,
} from "../events/application-auth/index.js";
import type {
  ApplicationTokenValidationRepository,
  ApplicationRefreshTokenRecord,
  ApplicationTokenLiveStateRecord,
} from "../repositories/ApplicationTokenValidationRepository.js";

export type ApplicationTokenValidationReasonCategory =
  | "malformed"
  | "signature_invalid"
  | "expired"
  | "issuer_mismatch"
  | "audience_mismatch"
  | "application_inactive"
  | "client_inactive"
  | "user_inactive"
  | "session_inactive"
  | "token_family_revoked";

export interface ValidateApplicationTokenInput {
  token: string;
  realm: AuthRealm;
  expectedAudience: string;
}

interface TokenBinding {
  realm: AuthRealm;
  userId: string;
  clientId: string;
  sessionId: string;
  tokenFamilyId: string;
  scopes: readonly string[];
  issuedAt: Date;
  expiresAt: Date;
}

export interface ActiveApplicationTokenValidationResult extends TokenBinding {
  operatorEpoch?: number | null;
  status: "active";
  expirySource: "token" | "session" | "grant";
  consentId: string | null;
  issuer: string;
  audience: string;
  actorType: "application_user" | "platform_user";
}

export interface InactiveApplicationTokenValidationResult {
  status: "invalid";
  reasonCategory: ApplicationTokenValidationReasonCategory;
}

export type ApplicationTokenValidationResult =
  | ActiveApplicationTokenValidationResult
  | InactiveApplicationTokenValidationResult
  | { status: "unavailable" };

export interface ClientTokenInput extends ValidateApplicationTokenInput {
  expectedClientId: string;
}

export function liveStateReason(
  state: ApplicationTokenLiveStateRecord,
  now: Date,
): ApplicationTokenValidationReasonCategory | null {
  if (!state.clientActive) {
    return "client_inactive";
  }
  if (!state.userActive) {
    return "user_inactive";
  }
  if (!state.sessionExpiresAt || state.sessionExpiresAt <= now) {
    return "session_inactive";
  }
  if (!state.tokenFamilyActive || !state.grantExpiresAt || state.grantExpiresAt <= now) {
    return "token_family_revoked";
  }
  return null;
}

/** Only public verification keys may be reused. Every authorization reads current IAM state. */
export class ApplicationTokenValidationService {
  constructor(
    private readonly repository: ApplicationTokenValidationRepository,
    private readonly invalidation: ApplicationAuthLiveStateInvalidationBus,
    private readonly publicBaseUrl: string,
    private readonly platformRealmId: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    const url = new URL(publicBaseUrl);
    if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
      throw new Error("IAM public base URL must be an origin");
    }
    this.publicBaseUrl = url.origin;
  }

  private issuer(realm: AuthRealm) {
    return this.publicBaseUrl + realmBasePath(realm);
  }

  private inactive(
    reasonCategory: ApplicationTokenValidationReasonCategory,
  ): InactiveApplicationTokenValidationResult {
    return { status: "invalid", reasonCategory };
  }

  /** Check a previously verified platform binding without retaining or replaying credentials.
   * Let storage failures propagate so they cannot become a durable denial.
   */
  async verifyWorkflowGrant(auth: WorkflowAuthorizationContext): Promise<boolean> {
    const now = this.now();
    const { grant } = auth;
    const operator = auth.kind === "operator";
    if (
      (operator ? auth.mode !== "OPERATOR" : auth.mode !== "TENANT") ||
      !grant.scopes.length ||
      grant.expiresAt <= now.getTime() ||
      grant.expiresAt <= auth.admittedAt
    ) {
      return false;
    }
    const realm: AuthRealm = operator
      ? { kind: "platform", id: this.platformRealmId, mode: "OPERATOR" }
      : { kind: "platform", id: this.platformRealmId };
    const { resource: audience, clientId } = platformBinding(realm);
    const state = await this.repository.readLiveState({
      realm,
      audience,
      clientId,
      userId: auth.subject,
      sessionId: auth.sessionId,
      tokenFamilyId: grant.id,
      now,
    });
    const checkedAt = this.now();
    return (
      liveStateReason(state, checkedAt) === null &&
      (!operator || (state.operatorEpoch != null && state.operatorEpoch === auth.roleEpoch)) &&
      grant.expiresAt > checkedAt.getTime() &&
      grant.expiresAt <= state.sessionExpiresAt!.getTime() &&
      grant.expiresAt <= state.grantExpiresAt!.getTime() &&
      grant.scopes.every((scope) => state.scopes.includes(scope))
    );
  }

  validateOperatorAccessToken(token: string) {
    return this.validateAccessToken({
      token,
      realm: { kind: "platform", id: this.platformRealmId, mode: "OPERATOR" },
      expectedAudience: OPS_RESOURCE,
    });
  }

  validateAdminAccessToken(token: string) {
    return this.validateAccessToken({
      token,
      realm: { kind: "platform", id: this.platformRealmId },
      expectedAudience: ADMIN_RESOURCE,
    });
  }

  validateAccessToken(input: ValidateApplicationTokenInput) {
    return this.validate(input, "access");
  }

  introspect(input: ClientTokenInput) {
    return this.validate(input, "either", input.expectedClientId);
  }

  private async validate(
    input: ValidateApplicationTokenInput,
    type: "access" | "either",
    expectedClientId?: string,
  ): Promise<ApplicationTokenValidationResult> {
    const { realm, expectedAudience: audience, token } = input;
    const expected =
      realm.kind === "platform"
        ? platformBinding(realm).resource
        : createApplicationResource(realm.applicationId);
    if (
      expected !== audience ||
      !token ||
      token.length > MAX_TOKEN_BYTES ||
      (realm.kind === "platform" && realm.id !== this.platformRealmId)
    ) {
      return this.inactive("malformed");
    }
    try {
      const now = this.now();
      const refresh =
        type === "either"
          ? await this.repository.findRefreshTokenByHash(realm, tokenKey(token, "refresh_token"))
          : null;
      const binding = refresh
        ? this.refreshBinding(refresh, now, audience)
        : await this.accessBinding(input, now);
      if ("status" in binding) {
        return binding;
      }
      if (expectedClientId !== undefined && binding.clientId !== expectedClientId) {
        return this.inactive("client_inactive");
      }
      const known: readonly string[] = oauthScopes(realm.kind);
      if (
        !binding.scopes.length ||
        new Set(binding.scopes).size !== binding.scopes.length ||
        binding.scopes.some((scope) => !known.includes(scope))
      ) {
        return this.inactive("malformed");
      }
      if (binding.expiresAt <= now) {
        return this.inactive("expired");
      }
      const state = await this.repository.readLiveState({ ...binding, audience, now });
      const checkedAt = this.now();
      const reason = liveStateReason(state, checkedAt);
      if (reason) {
        return this.inactive(reason);
      }
      if (binding.expiresAt <= checkedAt) {
        return this.inactive("expired");
      }
      if (!binding.scopes.every((scope) => state.scopes.includes(scope))) {
        return this.inactive("token_family_revoked");
      }
      // Keep the cause of the effective deadline for requests still in flight at dispatch.
      // Prefer a terminal session or grant deadline over a simultaneous token expiry.
      const sessionDeadline = state.sessionExpiresAt!.getTime();
      const grantDeadline = state.grantExpiresAt!.getTime();
      const deadline = Math.min(binding.expiresAt.getTime(), sessionDeadline, grantDeadline);
      let expirySource: ActiveApplicationTokenValidationResult["expirySource"] = "token";
      if (deadline === sessionDeadline) {
        expirySource = "session";
      } else if (deadline === grantDeadline) {
        expirySource = "grant";
      }
      return Object.freeze({
        ...binding,
        status: "active" as const,
        scopes: Object.freeze(binding.scopes),
        actorType:
          realm.kind === "platform" ? ("platform_user" as const) : ("application_user" as const),
        issuer: this.issuer(realm),
        audience,
        consentId: state.consentId,
        ...(realm.kind === "platform" && realm.mode === "OPERATOR"
          ? { operatorEpoch: state.operatorEpoch }
          : {}),
        expiresAt: new Date(deadline),
        expirySource,
      });
    } catch {
      // An unavailable key store or grant read has no bearing on the user's credentials.
      return { status: "unavailable" };
    }
  }

  private async accessBinding(
    input: ValidateApplicationTokenInput,
    now: Date,
  ): Promise<TokenBinding | InactiveApplicationTokenValidationResult> {
    const { realm, token } = input;
    const payload = await verifyRealmJwt(this.repository, realm, token, "access");
    if (!payload) {
      return this.inactive("signature_invalid");
    }
    const parsed = accessClaims.safeParse(payload);
    if (!parsed.success) {
      return this.inactive("malformed");
    }
    const c = parsed.data;
    const correctOwner =
      realm.kind === "platform"
        ? c.actor_type === "platform_user" &&
          c.application_id === undefined &&
          c.client_id === platformBinding(realm).clientId
        : c.actor_type === "application_user" && c.application_id === realm.applicationId;
    if (!correctOwner || c.iss !== this.issuer(realm)) {
      return this.inactive("issuer_mismatch");
    }
    if (c.aud !== input.expectedAudience || c.client_id !== c.azp) {
      return this.inactive("audience_mismatch");
    }
    if (
      c.iat * 1000 > now.getTime() + 30000 ||
      c.iat >= c.exp ||
      c.exp > 8.64e12 ||
      (c.nbf !== undefined && c.nbf * 1000 > now.getTime())
    ) {
      return this.inactive("malformed");
    }
    return {
      realm,
      clientId: c.client_id,
      userId: c.sub,
      sessionId: c.sid,
      tokenFamilyId: c.token_family_id,
      scopes: c.scope.split(" "),
      issuedAt: new Date(c.iat * 1000),
      expiresAt: new Date(c.exp * 1000),
    };
  }

  private refreshBinding(
    row: ApplicationRefreshTokenRecord | null,
    now: Date,
    audience: string,
  ): TokenBinding | InactiveApplicationTokenValidationResult {
    if (!row) {
      return this.inactive("malformed");
    }
    if (
      row.revoked ||
      !row.referenceId ||
      row.resources?.length !== 1 ||
      row.resources[0] !== audience
    ) {
      return this.inactive("token_family_revoked");
    }
    if (row.expiresAt <= now) {
      return this.inactive("expired");
    }
    if (!row.sessionId) {
      return this.inactive("session_inactive");
    }
    return {
      realm: row.realm,
      clientId: row.clientId,
      userId: row.userId,
      sessionId: row.sessionId,
      tokenFamilyId: row.referenceId,
      scopes: row.scopes,
      issuedAt: row.createdAt,
      expiresAt: row.expiresAt,
    };
  }

  /** Called after client authentication. The untrusted hint never determines the token type. */
  async revoke(input: ClientTokenInput): Promise<"ok" | "unsupported_token_type" | "unavailable"> {
    const { realm, token, expectedClientId: clientId } = input;
    auditRevocation(0);
    if (!token || token.length > MAX_TOKEN_BYTES) {
      return "ok";
    }
    try {
      const row = await this.repository.findRefreshTokenByHash(
        realm,
        tokenKey(token, "refresh_token"),
      );
      if (!row) {
        const result = await this.validate(input, "access", clientId);
        if (result.status === "unavailable") {
          return "unavailable";
        }
        return result.status === "active" ? "unsupported_token_type" : "ok";
      }
      if (row?.clientId !== clientId || !row.sessionId || !row.referenceId) {
        return "ok";
      }
      const owner = {
        userId: row.userId,
        sessionId: row.sessionId,
        tokenFamilyId: row.referenceId,
      };
      // A rotated predecessor still identifies its own grant. This is not a refresh replay.
      const changed = await this.repository.revokeTokenFamily({
        realm,
        clientId,
        ...owner,
        revokedAt: this.now(),
      });
      auditRevocation(changed, owner.userId);
      if (changed) {
        await this.publish(realm, { kind: "token_family", clientId, ...owner });
      }
      return "ok";
    } catch {
      return "unavailable";
    }
  }

  async revokeClientSession(input: {
    realm: AuthRealm;
    clientId: string;
    refreshToken?: string;
    idTokenHint?: string;
  }): Promise<{ revoked: boolean; userId?: string }> {
    const { realm, clientId, refreshToken, idTokenHint } = input;
    let subject: { userId: string; sessionId: string } | undefined;
    if (refreshToken) {
      const row = await this.repository.findRefreshTokenByHash(
        realm,
        tokenKey(refreshToken, "refresh_token"),
      );
      if (!row?.sessionId || row.clientId !== clientId) {
        return { revoked: false };
      }
      subject = { userId: row.userId, sessionId: row.sessionId };
    }
    if (idTokenHint) {
      const hint = await verifyRealmJwt(this.repository, realm, idTokenHint, "id");
      if (
        !hint ||
        hint.iss !== this.issuer(realm) ||
        (Array.isArray(hint.aud) ? !hint.aud.includes(clientId) : hint.aud !== clientId) ||
        typeof hint.sub !== "string" ||
        typeof hint.sid !== "string" ||
        hint.token_family_id !== undefined ||
        (subject && (subject.userId !== hint.sub || subject.sessionId !== hint.sid))
      ) {
        return { revoked: false };
      }
      subject = { userId: hint.sub, sessionId: hint.sid };
    }
    if (!subject) {
      return { revoked: false };
    }
    const revoked = await this.repository.revokeSession({
      realm,
      ...subject,
      revokedAt: this.now(),
    });
    auditRevocation(revoked ? 1 : 0, subject.userId);
    await this.publish(realm, { kind: "session", ...subject });
    return { revoked, userId: subject.userId };
  }

  private async publish(
    realm: AuthRealm,
    change: Omit<
      ApplicationAuthLiveStateInvalidationEvent,
      "schemaVersion" | "occurredAt" | "applicationId"
    >,
  ) {
    if (realm.kind === "platform") {
      return;
    }
    await this.invalidation.publishAfterCommit({
      schemaVersion: 1,
      ...change,
      applicationId: realm.applicationId,
      occurredAt: this.now().toISOString(),
    });
  }
}
