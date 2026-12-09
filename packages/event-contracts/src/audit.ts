import type { AggregateMutationAudit } from "./types.js";

const auditedEventTypes = new Set<string>();

/**
 * Registers event types whose payload carries an audit envelope. Services declare them in
 * `contributions.auditedEvents`; bootstrap registers the declarations of every configured
 * service, so producers and Audit see the same set in every runtime.
 */
export function registerAuditedEventTypes(eventTypes: Iterable<string>): void {
  for (const eventType of eventTypes) auditedEventTypes.add(eventType);
}

/** Event types Audit subscribes to, sorted. */
export function listAuditedEventTypes(): readonly string[] {
  return [...auditedEventTypes].sort();
}

export type AggregateMutationAuditInput = Omit<AggregateMutationAudit, "kind" | "schemaVersion">;

/**
 * The only way to build an audit envelope. The event type must be registered as audited, so an
 * envelope never travels on an event Audit does not subscribe to.
 */
export function aggregateMutationAudit(
  eventType: string,
  audit: AggregateMutationAuditInput,
): AggregateMutationAudit {
  if (!auditedEventTypes.has(eventType)) {
    throw new Error(`Event type ${eventType} is not subscribed by Audit`);
  }
  return { kind: "aggregate-mutation", schemaVersion: 1, ...audit };
}
