import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { OrganizationUpdateKey } from "../../repositories/organization/OrganizationUpdateResultRepository.js";
import { retryDurableOperation, type WorkflowExecutionContext } from "@zaytra/service-runtime";
import type {
  OrganizationAggregateUpdateWorkflowResult,
  OrganizationAuditOperation,
  OrganizationUpdateChanges,
  OrganizationUpdateOperationResult,
} from "./dto/index.js";
import { LogoAttachments } from "./LogoAttachments.js";

import type { Command, Settlement, Stored } from "./organizationUpdateTypes.js";
import { publication, matching, restore } from "./organizationUpdateOutcome.js";
import type { OrganizationUpdateResultRepository } from "../../repositories/organization/OrganizationUpdateResultRepository.js";

type RecoverySteps = Pick<
  OrganizationUpdateResultRepository,
  "resolveAttempt" | "resolveOrCancel" | "markReleased" | "acknowledge"
> & {
  complete(key: OrganizationUpdateKey): Promise<void>;
  emitRole(
    input: Settlement,
    operation: OrganizationAuditOperation,
    context?: WorkflowExecutionContext,
  ): Promise<void>;
  emitOwnerChanged(input: Settlement, from: string, to: string, at: string): Promise<void>;
  emitUpdated(
    input: Settlement,
    changes: OrganizationUpdateChanges,
    context?: WorkflowExecutionContext,
  ): Promise<void>;
};

export function mergeOrganizationChanges(
  target: OrganizationUpdateChanges,
  source: OrganizationUpdateChanges | null,
): OrganizationUpdateChanges {
  return {
    operations: [...target.operations, ...(source?.operations ?? [])],
    affectedUserIds: [...target.affectedUserIds, ...(source?.affectedUserIds ?? [])],
  };
}

/** All I/O goes through the workflow's decorated steps. Recovery never replays the write. */
export class OrganizationUpdateRecovery {
  constructor(
    private readonly steps: RecoverySteps,
    private readonly attachments: LogoAttachments,
  ) {}
  private async resolveFailure(key: OrganizationUpdateKey) {
    // If the commit is ambiguous, only a new transaction holding the same key can decide.
    const decision = await retryDurableOperation(() => this.steps.resolveOrCancel(key));
    if (decision.release) {
      const { fileId, attachmentId } = decision.release;
      await this.attachments.release({
        operation: "release",
        fenceIfAbsent: true,
        fileId,
        attachmentId,
        organizationId: key.organizationId,
        effectId: key.commandId + ":release",
      });
      await retryDurableOperation(() => this.steps.markReleased(key, attachmentId));
    }
    return decision;
  }
  async failedAttempt(input: Command, error: unknown): Promise<Stored> {
    // A failed attempt is not a decision to abandon the command. A later owner
    // recovery can fence the intent, but only after ruling out live attempts.
    const saved = await retryDurableOperation(() => this.steps.resolveAttempt(input.key));
    if (saved) {
      return matching(input, saved);
    }
    throw error;
  }
  async recover(key: OrganizationUpdateKey, publicationContext: WorkflowExecutionContext) {
    const decision = await this.resolveFailure(key);
    if (!decision.result || decision.result.status === "conflict") {
      throw new Error(
        decision.cancelled ? "Preparation cancelled" : "Missing matching IAM evidence",
      );
    }
    return this.finishStored(
      { key, organizationId: key.organizationId },
      decision.result,
      publicationContext,
    );
  }

  async finishStored(
    input: Settlement,
    saved: Stored,
    context?: WorkflowExecutionContext,
  ): Promise<OrganizationAggregateUpdateWorkflowResult> {
    const { outcome } = saved;
    const steps = restore(outcome);
    const results = steps.map((step) => step.result);
    if (saved.status === "pending") {
      if (outcome.media && !saved.mediaSettled) {
        const { effectId, fileId, attachmentId } = outcome.media;
        await this.attachments.release({
          operation: "release",
          fenceIfAbsent: outcome.media.kind === "releasePrepared",
          organizationId: input.organizationId,
          effectId,
          fileId,
          attachmentId,
        });
        await retryDurableOperation(() => this.steps.acknowledge(input.key, "media", effectId));
      }
      if (outcome.kind === "committed" && outcome.eventId && !saved.eventAccepted) {
        const changes = steps.reduce<OrganizationUpdateChanges>(
          (all, step) => mergeOrganizationChanges(all, step.changes),
          { operations: [], affectedUserIds: [] },
        );
        if (outcome.eventId !== publication(input.key).eventId || !changes.operations.length) {
          throw new Error("Invalid organization event");
        }
        const eventId = outcome.eventId;
        // The group acknowledgement covers every child publication. Each position has a
        // deterministic identity even when two updates target the same role or recovery resumes.
        for (const operation of changes.operations) {
          if (operation.type === "ownership") {
            const affected = outcome.operations[operation.position]?.audit?.affectedUserIds;
            const [from, to] = affected ?? [];
            if (
              !outcome.application ||
              !from ||
              !to ||
              from === to ||
              affected?.length !== 2 ||
              to !== operation.target.id
            ) {
              throw Error("Invalid committed ownership change");
            }
            await this.steps.emitOwnerChanged(input, from, to, outcome.application.appliedAt);
          }
          if (operation.target.type === GlobalIdEntity.Role) {
            await this.steps.emitRole(input, operation, context);
          }
        }
        await this.steps.emitUpdated(
          input,
          { ...changes, applications: outcome.application ? [outcome.application] : [] },
          context,
        );
        await retryDurableOperation(() => this.steps.acknowledge(input.key, "event", eventId));
      }
      await retryDurableOperation(() => this.steps.complete(input.key));
    }
    if (outcome.kind === "rejected") {
      return {
        organization: null,
        operationResults: results,
        userErrors: outcome.operations.flatMap((op) => (op.status === "rejected" ? op.errors : [])),
      };
    }
    return organizationSuccess(input, results);
  }
}

export function organizationSuccess(
  input: Settlement,
  operationResults: readonly OrganizationUpdateOperationResult[],
): OrganizationAggregateUpdateWorkflowResult {
  return { organization: { id: input.organizationId }, operationResults, userErrors: [] };
}
