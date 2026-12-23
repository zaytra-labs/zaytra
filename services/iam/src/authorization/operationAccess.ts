import type { Action } from "@zaytra/rbac";
import type { UserError } from "@zaytra/service-runtime";
import type { AccessRequest } from "./accessScope.js";
import type { AuthorizationPolicy } from "./AuthorizationPolicy.js";

export type OperationGate = Readonly<{
  position: number;
  request: AccessRequest;
  requires?: "member" | "owner";
}>;

export interface RejectedOperation {
  readonly kind: "rejected";
  readonly position: number;
  readonly error: UserError;
}

export function organizationGate(
  organizationId: string,
  resource: "org.members" | "org.roles" | "org.projects" | "org.profile",
  action: Action,
  position = 0,
  requires?: OperationGate["requires"],
): OperationGate {
  return {
    position,
    request: { scope: { kind: "org", organizationId }, resource, action },
    requires,
  };
}

export function reject(
  position: number,
  code: string,
  message: string,
  field: string[] | null = null,
): RejectedOperation {
  return { kind: "rejected", position, error: { code, message, field } };
}

/** Permissions earned inside a command cannot expand the authority it started with. */
export async function allowedAtBoth(
  initial: AuthorizationPolicy,
  current: AuthorizationPolicy,
  userId: string,
  requests: readonly AccessRequest[],
) {
  const checks = requests.map((request) => ({ userId, request }));
  const start = await initial.allowsMany(checks);
  if (initial === current) {
    return start;
  }
  const now = await current.allowsMany(checks);
  return start.map((allowed, i) => allowed && now[i] === true);
}

export async function checkOperations(
  initial: AuthorizationPolicy,
  current: AuthorizationPolicy,
  userId: string,
  gates: readonly OperationGate[],
): Promise<RejectedOperation | null> {
  const allowed = await allowedAtBoth(
    initial,
    current,
    userId,
    gates.map((gate) => gate.request),
  );
  const membership = current.subject(userId)?.membership;
  for (const [i, { position, request, requires }] of gates.entries()) {
    if (!current.ready(request.scope)) {
      return reject(position, "NOT_FOUND", "Project not found", ["projectId"]);
    }
    if (!allowed[i]) {
      return reject(position, "FORBIDDEN", `Access denied: ${request.resource}:${request.action}`);
    }
    if (requires === "owner" && !membership?.isOwner) {
      return reject(position, "FORBIDDEN", "Only the current owner can perform this operation");
    }
    if (requires === "member" && !membership) {
      return reject(position, "FORBIDDEN", "Organization membership is required");
    }
  }
  return null;
}
