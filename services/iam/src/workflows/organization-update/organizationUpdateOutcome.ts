import { publicationIdentity } from "@zaytra/event-contracts";
import { type OrganizationUpdateOutcome } from "../../authorization/organizationUpdateOutcome.js";
import type {
  Lookup,
  OrganizationUpdateKey,
} from "../../repositories/organization/OrganizationUpdateResultRepository.js";
import { KernelError, buildIdempotencyKey } from "@zaytra/service-runtime";
import type { OrganizationAuditOperation } from "./dto/index.js";

import type { Command, Stored, OrganizationUpdateStepResult } from "./organizationUpdateTypes.js";
export function publication({ commandId, organizationId }: OrganizationUpdateKey) {
  const request = {
    source: "workflow" as const,
    workflowId: commandId,
    stepId: "emitOrganizationUpdated",
    callId: organizationId,
    organizationId,
  };
  const emitKey = "organization:" + organizationId;
  const { eventId } = publicationIdentity({
    organizationId,
    parentWorkflowId: buildIdempotencyKey("events.emit", request),
    eventType: "organizationUpdated",
    emitKey,
  });
  return { request, emitKey, eventId };
}

export function matching(input: Command, row: Lookup): Stored {
  if (row.status === "conflict") {
    throw new KernelError("Command content changed", "IDEMPOTENCY_CONFLICT");
  }
  const ops = row.outcome.operations;
  if (
    ops.length !== input.operations.length ||
    ops.some((op, p) => op.type !== input.operations[p]?.type)
  ) {
    throw new Error("Invalid organization result positions");
  }
  return row;
}

export function restore(outcome: OrganizationUpdateOutcome): OrganizationUpdateStepResult[] {
  if (outcome.kind === "rejected") {
    return outcome.operations.map(({ type, errors }) => ({
      result: { type, errors, applied: false },
      changes: null,
    }));
  }
  return outcome.operations.map(
    ({ type, entity, assignmentId, userId, domain, role, applied, audit }, position) => {
      const memberId =
        assignmentId ??
        (entity?.type === "Member" && type !== "memberAccessRemove" ? entity.id : undefined);
      return {
        result: {
          type,
          applied,
          entityId: entity?.id,
          memberId,
          ...(role ? { role } : {}),
          ...(userId && domain ? { assignment: { userId, domain } } : {}),
          errors: [],
        },
        changes:
          audit && entity
            ? {
                affectedUserIds: audit.affectedUserIds,
                operations: [
                  {
                    position,
                    type,
                    action: audit.action,
                    target: entity as OrganizationAuditOperation["target"],
                    changes: audit.changes,
                  },
                ],
              }
            : null,
      };
    },
  );
}
