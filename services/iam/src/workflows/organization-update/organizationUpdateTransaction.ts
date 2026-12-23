import { aggregateMutationAudit } from "@zaytra/event-contracts";
import { organizationUpdateOutcome } from "../../authorization/organizationUpdateOutcome.js";
import { KernelError, type UserError } from "@zaytra/service-runtime";
import { applyOrganizationCommand, type PreparedLogo } from "../../services/organizationCommand.js";

import type { Command } from "./organizationUpdateTypes.js";
import type { Repository } from "../../repositories/Repository.js";
import { publication } from "./organizationUpdateOutcome.js";
import { recorded } from "./organizationUpdateAudit.js";
import { rejection, rejectedValidation } from "./organizationUpdateErrors.js";

export function applyGroupTransaction(
  repository: Pick<
    Repository,
    | "commandResults"
    | "organizationUpdateResult"
    | "organization"
    | "membership"
    | "role"
    | "authorization"
    | "project"
  >,
  input: Command,
  prepared: PreparedLogo | undefined,
  exclusive: boolean,
) {
  const { key } = input;
  return repository.organizationUpdateResult.apply(key, async () => {
    const outcome = await applyOrganizationCommand(
      repository,
      {
        organizationId: key.organizationId,
        actorId: key.actorId,
        operations: input.operations,
        exclusive,
      },
      prepared,
    );
    const first = input.operations[0]!;
    const fileId = first.type === "fields" ? first.command.logoId : null;
    const linked =
      prepared?.attachmentId && fileId
        ? { attachmentId: prepared.attachmentId, fileId }
        : undefined;
    const effectId = key.commandId + ":release";
    if (outcome.kind === "rejected") {
      const { userErrors } = rejectedValidation(input, outcome);
      const denied = rejection(input, outcome.position, userErrors as UserError[]);
      if (linked) {
        denied.media = { ...linked, kind: "releasePrepared", effectId };
      }
      throw new KernelError("Organization update rejected", "IAM_GROUP_REJECTED", denied);
    }
    const appliedOperations: import("./dto/index.js").OrganizationAuditOperation[] = [];
    const operations = outcome.results.map((result, p) => {
      const op = input.operations[p]!;
      const step = recorded(op, p, result);
      const audit = step.changes?.operations[0];
      if (audit) {
        appliedOperations.push(audit);
      }
      return {
        type: op.type,
        applied: result.applied,
        ...(audit
          ? {
              entity: audit.target,
              audit: {
                action: audit.action,
                changes: audit.changes,
                affectedUserIds: result.affectedUserIds,
              },
            }
          : {}),
        ...(!audit && result.member ? { entity: { type: "Member", id: result.member.id } } : {}),
        ...(result.role
          ? { role: result.role, entity: { type: "Role", id: result.entityId } }
          : {}),
        ...(result.member ? { userId: result.member.userId, domain: result.member.domain } : {}),
        ...(result.firstAssignment ? { assignmentId: result.firstAssignment.id } : {}),
      };
    });
    const unused =
      outcome.unused && linked ? { ...linked, kind: "releaseUnused", effectId } : undefined;
    const media = outcome.previous
      ? { ...outcome.previous, kind: "releasePrevious", effectId }
      : unused;
    const positions = operations.flatMap((op, i) => (op.applied ? [i] : []));
    const application = positions.length
      ? await repository.commandResults.application(
          { type: "Organization", id: key.organizationId },
          positions,
        )
      : undefined;
    if (application) {
      aggregateMutationAudit("organizationUpdated", {
        aggregate: application.subject,
        action: "UPDATE",
        scope: "ORGANIZATION",
        projectId: null,
        command: "organizationUpdate",
        operations: appliedOperations,
        applications: [application],
      });
    }
    const committed = organizationUpdateOutcome.parse({
      application,
      kind: "committed",
      operations,
      ...(media ? { media } : {}),
      ...(operations.some((op) => op.applied) ? { eventId: publication(key).eventId } : {}),
    });
    if (committed.kind !== "committed") {
      throw new Error("Invalid organization outcome");
    }
    return committed;
  });
}
