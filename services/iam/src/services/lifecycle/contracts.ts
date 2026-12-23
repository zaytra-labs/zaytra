import { getServiceConfig } from "@zaytra/service-config";
import { hashContent, type WorkflowAuthorizationContext } from "@zaytra/service-runtime";
import { z } from "zod";

export const resourceId = z.uuid().transform((id) => id.toLowerCase());
export const commandKey = z.string().trim().min(1).max(200);
export const reason = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .regex(/^[^@\r\n]+$/);
const hold = { organizationId: resourceId, commandKey, reason };
export const setHold = z.strictObject({
  ...hold,
  externalRef: z.string().trim().min(1).max(200).optional(),
});
export const clearHold = z.strictObject(hold);
// Only the internal operator binding may address a project.
export const operatorSetHold = setHold.extend({ projectId: resourceId.optional() });
export const operatorClearHold = clearHold.extend({ projectId: resourceId.optional() });
export const stateQuery = z.strictObject({
  organizationId: resourceId.optional(),
  cursor: resourceId.optional(),
  limit: z.number().int().min(1).max(100).default(50),
});

export type Authority =
  | Extract<WorkflowAuthorizationContext, { kind: "operator" | "tenant" }>
  | { kind: "integration"; service: string };

export type Target = { organizationId: string; projectId?: string };
export type Change = Target &
  (
    | { kind: "setHold"; reason: string; externalRef?: string }
    | { kind: "clearHold"; reason: string }
    | { kind: "delete"; handle?: string }
    | { kind: "restore"; requestId: string }
  );

export interface LifecycleInput {
  authority: Authority;
  change: Change;
  scopedKey: string;
  accountLookup?: string;
  digest: string;
}

export interface LifecycleResult {
  state?: string;
  requestId?: string;
  cutoffAt?: string;
  purgeDeadlineAt?: string;
  lifecycleGeneration?: number;
  source?: "OPERATOR" | "BILLING";
  generation?: number;
  active?: boolean;
  effectiveSuspended?: boolean;
  changed?: boolean;
  error?:
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "INVALID_HANDLE"
    | "ALREADY_PENDING"
    | "NOT_PENDING"
    | "EXPIRED"
    | "PARENT_CLOSED"
    | "TENANT_SUSPENDED"
    | "IDEMPOTENCY_CONFLICT"
    | "INVALID_INPUT";
}

// This binding is independent of permission to assign technical profiles.
export function billingService() {
  const config = z
    .object({ billingService: z.string().trim().min(1).optional() })
    .parse(getServiceConfig("iam").service);
  return config.billingService;
}

export function billingContactGranted() {
  return getServiceConfig("iam").service.billingOwnerContactRead === true;
}

export function capability(change: Change) {
  switch (change.kind) {
    case "delete":
      return "organizations:delete";
    case "restore":
      return "organizations:restore";
    default:
      return "holds:manage";
  }
}

// Account-only project replay must never resolve an arbitrary project to find its owner.
export function projectDeletionLookup(
  instance: string,
  subject: string,
  projectId: string,
  key: string,
) {
  return hashContent([
    instance,
    "tenant-receipt",
    subject,
    "delete",
    projectId,
    commandKey.parse(key),
  ]);
}

export function lifecycleInput(
  instance: string,
  authority: Authority,
  change: Change,
  key: string,
): LifecycleInput {
  const principal = authority.kind === "integration" ? authority.service : authority.subject;
  const scopedKey = hashContent([
    instance,
    authority.kind,
    principal,
    change.kind,
    change.organizationId,
    change.projectId ?? null,
    commandKey.parse(key),
  ]);
  const input = { authority, change, scopedKey, digest: hashContent(change) };
  if (authority.kind === "tenant" && change.kind === "delete" && change.projectId) {
    return {
      ...input,
      accountLookup: projectDeletionLookup(instance, principal, change.projectId, key),
    };
  }
  return input;
}
