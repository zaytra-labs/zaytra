import type { AuditEntryInput } from "./AuditEvent.js";

/** A search target never changes the read scope of its group. */
export function historyTargets(input: AuditEntryInput) {
  const targets = new Map<string, { targetType: string; targetId: string }>();
  targets.set(auditIdentityKey(input.aggregateType, input.aggregateId), {
    targetType: input.aggregateType,
    targetId: input.aggregateId,
  });
  for (const operation of input.operations) {
    if (!operation.target) {
      continue;
    }
    const key = auditIdentityKey(operation.target.type, operation.target.id);
    if (!targets.has(key)) {
      targets.set(key, {
        targetType: operation.target.type,
        targetId: operation.target.id,
      });
    }
  }
  return targets;
}
function auditIdentityKey(type: string, id: string): string {
  return JSON.stringify([type, id]);
}
