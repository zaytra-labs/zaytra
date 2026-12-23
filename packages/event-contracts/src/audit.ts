import { aggregateMutationAuditSchema } from "./audit-schema.js";
import type { AggregateMutationAudit } from "./types.js";

const auditedEventTypes = new Set<string>();

/**
 * Registers event types that require a separate audit fact. Services declare them in
 * `contributions.auditedEvents`; bootstrap registers the declarations of every configured
 * service, so producers and Audit see the same set in every runtime.
 */
export function registerAuditedEventTypes(eventTypes: Iterable<string>): void {
  for (const eventType of eventTypes) {
    auditedEventTypes.add(eventType);
  }
}

/** Audited publication types, sorted. */
export function listAuditedEventTypes(): readonly string[] {
  return [...auditedEventTypes].sort();
}

export type AggregateMutationAuditInput = Omit<
  AggregateMutationAudit,
  "kind" | "schemaVersion" | "scope" | "projectId"
> &
  (
    | { scope?: "PROJECT"; projectId: string }
    | { scope: "ORGANIZATION" | "INSTANCE"; projectId: null }
  );

export interface AuditContract {
  service: string;
  scope: "ORGANIZATION" | "PROJECT" | "INSTANCE";
  privateOnly?: boolean;
  commands?: readonly string[];
  targets?: readonly string[];
  visiblePaths?: readonly string[];
}

const contracts = new Map<string, AuditContract>();

export function registerAuditContract(eventType: string, contract: AuditContract) {
  const prior = contracts.get(eventType);
  if (prior && prior.service !== contract.service) {
    throw new Error("Duplicate audit owner for " + eventType);
  }
  contracts.set(eventType, contract);
  auditedEventTypes.add(eventType);
}

export function auditContract(eventType: string) {
  return contracts.get(eventType);
}

export function assertAuditContract(
  eventType: string,
  audit: AggregateMutationAudit,
  source?: string,
) {
  const contract = contracts.get(eventType);
  if (!contract) {
    if (source) {
      throw new Error("Missing audit contract");
    }
    return;
  }
  if (
    (audit.scope === "INSTANCE" &&
      (!contract.commands?.length || !contract.targets?.length || !contract.visiblePaths)) ||
    (contract.commands && audit.operations.length && !audit.applications?.length) ||
    (source && contract.service !== source) ||
    audit.scope !== contract.scope ||
    (contract.commands && !contract.commands.includes(audit.command)) ||
    (contract.targets && !contract.targets.includes(audit.aggregate.type))
  ) {
    throw new Error("Invalid audit producer, command or scope");
  }
  for (const operation of audit.operations) {
    if (operation.target && contract.targets && !contract.targets.includes(operation.target.type)) {
      throw new Error("Undeclared audit target");
    }
    for (const change of operation.changes) {
      if (
        contract.visiblePaths &&
        !contract.visiblePaths.some(
          (path) =>
            path === change.path ||
            (path.endsWith(".*") && change.path.startsWith(path.slice(0, -1))),
        ) &&
        (change.before?.state === "VISIBLE" || change.after?.state === "VISIBLE")
      ) {
        throw new Error("Undeclared visible audit value");
      }
    }
  }
}

/** Validate the owner's normalized changes before publication. Keep the result outside the
 * public payload. Owners can also call this inside their transaction to reject invalid changes. */
export function aggregateMutationAudit(
  eventType: string,
  audit: AggregateMutationAuditInput,
): AggregateMutationAudit {
  if (!auditedEventTypes.has(eventType)) {
    throw new Error(`Event type ${eventType} is not subscribed by Audit`);
  }
  const envelope: AggregateMutationAudit = {
    kind: "aggregate-mutation",
    schemaVersion: 1,
    ...audit,
    scope: audit.scope ?? "PROJECT",
  };
  const parsed = aggregateMutationAuditSchema.safeParse(envelope);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "audit"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid audit envelope for ${eventType}: ${issues}`);
  }
  assertAuditContract(eventType, parsed.data);
  return parsed.data;
}
