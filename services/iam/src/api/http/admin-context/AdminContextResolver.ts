import { getCache, iamTags, uncached } from "@zaytra/cache";
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { snapshotRbacCatalog } from "@zaytra/rbac";
import {
  parseResolvedAdminAccessContext,
  type ResolvedAdminAccessContext,
} from "@zaytra/request-context";
import { z } from "zod";
import { admission } from "../../../repositories/lifecycle/admission.js";
import { AuthorizationPolicy } from "../../../authorization/AuthorizationPolicy.js";
import type { Kernel } from "../../../kernel/Kernel.js";

export interface AdminContextResolveInput {
  readonly accessToken: string;
  readonly organizationId?: string;
  readonly projectId?: string;
  readonly projectName?: string;
}

export class AdminIdentityError extends Error {
  constructor(
    readonly code:
      "TOKEN_EXPIRED" | "SESSION_INVALID" | "GRANT_REVOKED" | "TOKEN_INVALID" | "AUTH_UNAVAILABLE",
  ) {
    super(code);
  }
}

export class TenantSuspended extends Error {
  constructor() {
    super("TENANT_SUSPENDED");
  }
}

export class AdminContextResolver {
  constructor(private readonly kernel: Kernel) {}

  async resolve(
    input: AdminContextResolveInput,
    catalog = snapshotRbacCatalog(),
  ): Promise<ResolvedAdminAccessContext | null> {
    const repository = this.kernel.repository;
    const token = await this.kernel.applicationTokenValidation.validateAdminAccessToken(
      input.accessToken,
    );
    if (token.status === "unavailable") {
      throw new AdminIdentityError("AUTH_UNAVAILABLE");
    }
    if (token.status === "invalid") {
      switch (token.reasonCategory) {
        case "expired":
          throw new AdminIdentityError("TOKEN_EXPIRED");
        case "user_inactive":
        case "session_inactive":
          throw new AdminIdentityError("SESSION_INVALID");
        case "token_family_revoked":
        case "client_inactive":
        case "application_inactive":
          throw new AdminIdentityError("GRANT_REVOKED");
        default:
          throw new AdminIdentityError("TOKEN_INVALID");
      }
    }

    // Keep dependency information in the envelope, but never let a version lease prove access.
    uncached("live-authorization");
    const cache = getCache();
    const grant = Object.freeze({
      id: token.tokenFamilyId,
      scopes: token.scopes,
      expiresAt: token.expiresAt.getTime(),
      expirySource: token.expirySource,
    });
    cache.expireAt(Math.min(grant.expiresAt, Date.now() + 30_000));
    const [profile, candidate] = await Promise.all([
      repository.user.findById(token.userId, { cache: "no-store" }),
      input.projectName ? repository.project.findContextProject(input.projectName) : null,
      cache.depend(iamTags.realm(token.realm.id)),
      cache.depend(iamTags.client(token.clientId)),
      cache.depend(iamTags.grant(token.tokenFamilyId)),
      cache.depend(iamTags.session(token.sessionId)),
      ...(token.consentId ? [cache.depend(iamTags.consent(token.consentId))] : []),
    ]);
    if (!profile || profile.id !== token.userId) {
      throw new AdminIdentityError("SESSION_INVALID");
    }
    const user = { id: profile.id, name: profile.name, email: profile.email };
    const sessionId = token.sessionId;
    let projectId: string | undefined;
    if (input.projectId !== undefined) {
      try {
        projectId = z
          .uuid()
          .parse(decodeGlobalIdByType(input.projectId, GlobalIdEntity.Project))
          .toLowerCase();
        if (!input.projectName || (candidate && candidate.id !== projectId)) {
          return null;
        }
      } catch {
        return null;
      }
    }
    if (input.projectName === undefined && input.organizationId === undefined) {
      return parseResolvedAdminAccessContext({
        user,
        sessionId,
        grant,
        organizationId: null,
        project: null,
        permissions: [],
        isOrganizationOwner: false,
      });
    }

    let organizationId: string | undefined;
    if (input.organizationId !== undefined) {
      try {
        organizationId = z
          .uuid()
          .parse(decodeGlobalIdByType(input.organizationId, GlobalIdEntity.Organization))
          .toLowerCase();
      } catch {
        return null;
      }
    }
    // Distinguish suspension only for an existing member of the exact target.
    // Never use this diagnostic query as a grant or return a stale context.
    const unavailable = async () => {
      if (
        (await admission(repository.txManager.getConnection(), {
          subject: user.id,
          organizationId,
          projectName: input.projectName,
          projectId,
        })) === "suspended"
      ) {
        throw new TenantSuspended();
      }
      return null;
    };
    if (
      input.projectName !== undefined &&
      (!candidate || (organizationId && candidate.organizationId !== organizationId))
    ) {
      return unavailable();
    }
    organizationId ??= candidate?.organizationId;
    if (!organizationId) {
      return null;
    }

    const result = await repository.authorization.readForContext({
      organizationId,
      userId: user.id,
      ...(candidate ? { project: { id: candidate.id, name: input.projectName! } } : {}),
    });
    if (result.kind !== "ready" || result.snapshot.organizationId !== organizationId) {
      return unavailable();
    }
    const policy = new AuthorizationPolicy(result.snapshot, catalog);
    const subject = policy.subject(user.id);
    if (!subject?.membership) {
      return null;
    }
    const selected = result.snapshot.projects.find(
      (row) =>
        row.id === candidate?.id &&
        row.name === input.projectName &&
        row.organizationId === organizationId,
    );
    if (candidate && !selected) {
      return null;
    }
    const project = selected
      ? {
          id: selected.id,
          organizationId: selected.organizationId,
          name: selected.name,
          displayName: selected.displayName,
        }
      : null;
    const isOrganizationOwner = subject.membership?.isOwner ?? false;
    const permissions = isOrganizationOwner
      ? []
      : await policy.permissionsFor(user.id, project?.id);
    return parseResolvedAdminAccessContext({
      user,
      sessionId,
      grant,
      organizationId,
      project,
      permissions,
      isOrganizationOwner,
    });
  }
}
