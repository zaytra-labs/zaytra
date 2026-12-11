import { aggregateMutationAuditSchema } from "./audit-schema.js";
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
 * envelope never travels on an event Audit does not subscribe to. The envelope is validated with the
 * schema Audit applies on delivery, so an invalid envelope fails the caller instead of being
 * rejected later by the asynchronous Audit handler. The check does not undo a mutation committed by
 * an earlier workflow step: build the envelope in the step that writes the mutation when both must
 * be atomic.
 */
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
  };
  const parsed = aggregateMutationAuditSchema.safeParse(envelope);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "audit"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid audit envelope for ${eventType}: ${issues}`);
  }
  return envelope;
}
