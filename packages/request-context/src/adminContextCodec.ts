import { Actions, snapshotRbacCatalog, type Action } from "@zaytra/rbac";
import type { AdminPermission, ResolvedAdminAccessContext } from "./adminAccessContext.js";

export const ADMIN_CONTEXT_VERSION = 4 as const;
export const ADMIN_CONTEXT_MAX_LENGTH = 16_384;
export const ADMIN_CONTEXT_MAX_GRANTS = 1_024;
export const ADMIN_CONTEXT_MAX_TRIPLES = ADMIN_CONTEXT_MAX_GRANTS * Actions.length;

type Grants = Record<Action, string[]>;
const empty = (): Grants => ({ read: [], write: [], admin: [] });

/** Group exact resource names by maximum action without inferring their domain from their prefix. */
export function compactPermissions(permissions: readonly AdminPermission[]) {
  const org = new Map<string, number>();
  const project = new Map<string, number>();
  for (const { domain, resource, action } of permissions) {
    const group = domain === "org" ? org : project;
    const bit = 1 << Actions.indexOf(action);
    const previous = group.get(resource) ?? 0;
    if (previous & bit) {
      throw new Error("Duplicate admin context permission");
    }
    group.set(resource, previous | bit);
  }
  if (org.size + project.size > ADMIN_CONTEXT_MAX_GRANTS) {
    throw new Error("Too many admin context grants");
  }
  function encode(group: Map<string, number>) {
    const result = empty();
    for (const [resource, mask] of group) {
      // Only a complete prefix of the action hierarchy may be compressed.
      if (mask === 1) {
        result.read.push(resource);
      } else if (mask === 3) {
        result.write.push(resource);
      } else if (mask === 7) {
        result.admin.push(resource);
      } else {
        throw new Error("Incomplete admin context hierarchy");
      }
    }
    return result;
  }
  return { org: encode(org), project: encode(project) };
}

/** Subject claim of a user. The signer, the verifier and the services compare this one form. */
export function adminContextSubject(userId: string) {
  return `user:${userId}`;
}

/** The signer supplies a validated, immutable resolver result. */
export function encodeAdminContext(context: ResolvedAdminAccessContext) {
  const { user, project, permissions, organizationId, sessionId, isOrganizationOwner } = context;
  return {
    schemaVersion: ADMIN_CONTEXT_VERSION,
    mode: "TENANT" as const,
    catalogFingerprint: snapshotRbacCatalog().fingerprint,
    sub: adminContextSubject(user.id),
    user: { name: user.name, email: user.email },
    sessionId,
    grant: context.grant,
    organizationId,
    project: project && { id: project.id, name: project.name, displayName: project.displayName },
    isOrganizationOwner,
    permissions: compactPermissions(permissions),
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Restore transport fields only. The caller validates every expanded tuple against the catalog. */
export function expandAdminContext(value: Record<string, unknown>) {
  const { permissions, user, project, sub, organizationId } = value;
  if (
    value.mode !== "TENANT" ||
    "roleEpoch" in value ||
    "target" in value ||
    value.catalogFingerprint !== snapshotRbacCatalog().fingerprint ||
    typeof sub !== "string" ||
    !sub.startsWith("user:") ||
    !record(user) ||
    "id" in user ||
    (project !== null && (!record(project) || "organizationId" in project)) ||
    !record(permissions) ||
    Object.keys(permissions).length !== 2
  ) {
    throw new Error("Invalid admin context payload");
  }
  const triples = [];
  let count = 0;
  for (const scope of ["org", "project"] as const) {
    const group = permissions[scope];
    if (!record(group) || Object.keys(group).length !== Actions.length) {
      throw new Error("Invalid admin context scope");
    }
    const seen = new Set<string>();
    for (const [level, action] of Actions.entries()) {
      const names = group[action];
      if (
        !Array.isArray(names) ||
        (count += names.length) > ADMIN_CONTEXT_MAX_GRANTS ||
        (scope === "project" && !project && names.length)
      ) {
        throw new Error("Invalid admin context grants");
      }
      for (const resource of names) {
        if (typeof resource !== "string" || seen.has(resource)) {
          throw new Error("Invalid admin context resource");
        }
        seen.add(resource);
        const domain = scope === "org" ? "org" : `project:${project?.id}`;
        for (const implied of Actions.slice(0, level + 1)) {
          triples.push({ domain, resource, action: implied });
        }
      }
    }
  }
  return {
    ...value,
    user: { ...user, id: sub.slice(5) },
    project: project && { ...project, organizationId },
    permissions: triples,
  };
}
