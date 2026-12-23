import type { Kernel } from "../../../kernel/Kernel.js";
import type {
  OrganizationAggregateUpdateWorkflowInput,
  OrganizationUpdateOperation,
} from "../dto/index.js";
import type { OrganizationUpdateKey } from "../../../repositories/organization/OrganizationUpdateResultRepository.js";
import type { PreparedLogo } from "../../../services/organizationCommand.js";
import type { Command, Rejection } from "../organizationUpdateTypes.js";
import { matching } from "../organizationUpdateOutcome.js";
import { applyGroupTransaction } from "../organizationUpdateTransaction.js";
import { planOrganizationUpdate } from "../organizationUpdatePlanner.js";

export class OrganizationUpdateScenario {
  constructor(private readonly kernel: Kernel) {}
  plan(input: OrganizationAggregateUpdateWorkflowInput) {
    return planOrganizationUpdate(this.kernel.repository, input);
  }
  apply(input: Command, prepared: PreparedLogo | undefined, exclusive: boolean) {
    return applyGroupTransaction(this.kernel.repository, input, prepared, exclusive);
  }
  lookup(key: OrganizationUpdateKey) {
    return this.kernel.repository.organizationUpdateResult.find(key);
  }
  reserveLogo(
    key: OrganizationUpdateKey,
    fileId: string,
    attachmentId: string,
    types: OrganizationUpdateOperation["type"][],
  ) {
    return this.kernel.repository.organizationUpdateResult.reserveLogo(
      key,
      fileId,
      attachmentId,
      types,
    );
  }
  resolveAttempt(key: OrganizationUpdateKey) {
    return this.kernel.repository.organizationUpdateResult.resolveAttempt(key);
  }
  resolveOrCancel(key: OrganizationUpdateKey) {
    return this.kernel.repository.organizationUpdateResult.resolveOrCancel(key);
  }
  markReleased(key: OrganizationUpdateKey, attachmentId: string) {
    return this.kernel.repository.organizationUpdateResult.markReleased(key, attachmentId);
  }
  async recordRejection(input: Command, outcome: Rejection) {
    return matching(
      input,
      await this.kernel.repository.organizationUpdateResult.rejectInTransaction(input.key, outcome),
    );
  }
  acknowledge(key: OrganizationUpdateKey, effect: "event" | "media", id: string) {
    return this.kernel.repository.organizationUpdateResult.acknowledge(key, effect, id);
  }
  async complete(key: OrganizationUpdateKey) {
    const row = await this.kernel.repository.organizationUpdateResult.complete(key);
    if (row?.status !== "completed") {
      throw new Error("Incomplete organization effects");
    }
  }
}
