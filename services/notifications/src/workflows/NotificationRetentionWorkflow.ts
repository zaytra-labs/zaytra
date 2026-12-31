import { addMilliseconds } from "@zaytra/drizzle-query";
import { Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  Workflow,
  WorkflowStep,
  InjectBroker,
  ServiceBroker,
} from "@zaytra/service-runtime";
import {
  DEFAULT_RETENTION_POLICY,
  type RetentionPolicy,
} from "../infrastructure/templates/TemplateDefinitionRegistry.js";
import { Kernel } from "../kernel/Kernel.js";
import type { NotificationRetentionInput } from "./types.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

@Injectable()
export class NotificationRetentionGlobalWorkflow extends BrokerWorkflows<
  NotificationRetentionInput,
  void
> {
  constructor(@InjectBroker("notifications") broker: ServiceBroker) {
    super(broker);
  }
  @Workflow("retentionGlobal")
  async run({ run }: NotificationRetentionInput): Promise<void> {
    // Cutoffs count from the start of the bucket, so a repeated pass removes the same rows.
    await this.cleanup(run.bucket);
    // Last step: the bucket is done, the scheduler does not claim it again.
    await this.broker.completeScheduledTask(run);
  }
  @WorkflowStep()
  private async cleanup(now: string): Promise<void> {
    const kernel = Kernel.getInstance();
    const cutoffs = (policy: RetentionPolicy) => ({
      snapshotCutoff: addMilliseconds(now, -policy.snapshotDays * DAY_MS),
      renderedCutoff: addMilliseconds(now, -policy.renderedContentHours * HOUR_MS),
    });
    const policies = new Map<string, { policy: RetentionPolicy; definitionKeys: string[] }>();
    for (const definition of kernel.definitions.list()) {
      const policy = definition.retentionPolicy;
      if (
        policy.snapshotDays === DEFAULT_RETENTION_POLICY.snapshotDays &&
        policy.renderedContentHours === DEFAULT_RETENTION_POLICY.renderedContentHours
      ) {
        continue;
      }
      const id = `${policy.snapshotDays}:${policy.renderedContentHours}`;
      const entry = policies.get(id) ?? { policy, definitionKeys: [] };
      entry.definitionKeys.push(definition.key);
      policies.set(id, entry);
    }
    await kernel.repository.privacy.runRetentionCleanup({
      policies: [...policies.values()].map(({ policy, definitionKeys }) => ({
        definitionKeys,
        ...cutoffs(policy),
      })),
      defaults: cutoffs(DEFAULT_RETENTION_POLICY),
    });
  }
}
