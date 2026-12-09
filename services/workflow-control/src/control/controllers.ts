import type { Policy } from "../repositories/ControlRepository.js";
import type { Repository } from "../repositories/Repository.js";
import { CommandRouter } from "./commandRouter.js";
import { ControlError } from "./errors.js";

export class Controllers {
  constructor(
    private readonly repository: Repository,
    private readonly router: CommandRouter,
    private readonly warn: (message: string) => void,
    // Policy observation is not part of the core (BR-wfca): it is disabled unless explicitly
    // enabled.
    private readonly options: { readonly policyObservation: boolean } = {
      policyObservation: false,
    },
  ) {}
  /** Expiry pass: recovery sees incarnations that became DEAD in the same pass. */
  async tick() {
    await this.repository.control.expire();
    for (const target of await this.repository.control.deadCandidates()) {
      try {
        await this.router.recover(target.application_id, target.id, {
          actor: "control-plane:recovery",
        });
      } catch (error) {
        if (
          error instanceof ControlError &&
          ["NO_HEALTHY_EXECUTOR", "RECOVERY_IN_PROGRESS", "EXECUTOR_NOT_DEAD"].includes(error.code)
        )
          continue;
        this.warn(`Recovery: ${String(error)}`);
      }
    }
    const history = this.repository.history;
    let retentionDue = false;
    for (const policy of await this.repository.control.duePolicies()) {
      if (policy.system_schema === history.schema) {
        retentionDue = true;
      } else if (policy.system_schema) {
        // Business checkpoints of such a schema live in another database: counted as orphans, they
        // would be deleted for live workflows.
        this.warn(
          `Retention cleanup: ${policy.application_name} uses system schema ${policy.system_schema}, not ${history.schema}`,
        );
      }
      if (this.options.policyObservation) {
        await this.observe(policy);
      }
      if (policy.workflow_timeout_seconds !== null) {
        try {
          await this.router.request(
            policy.application_id,
            {
              type: "retention",
              body: {
                timeout_cutoff_epoch_ms: Date.now() - policy.workflow_timeout_seconds * 1000,
              },
            },
            { actor: "control-plane:policy", technicalAudit: true },
          );
        } catch (error) {
          this.warn(`Workflow timeout: ${String(error)}`);
        }
      }
    }
    if (retentionDue) {
      try {
        const result = await history.cleanup();
        if (result.blockedBy === "writers") {
          this.warn(
            `Retention cleanup: workflow writers held schema ${history.schema} past the lock timeout in phase ${result.phase}`,
          );
        }
      } catch (error) {
        this.warn(`Retention cleanup: ${String(error)}`);
      }
    }
  }

  /** Policy observation: pending aggregates, alert and the recommended number of executors. */
  private async observe(policy: Policy) {
    try {
      const aggregates = await this.router.read(policy.application_id, {
        type: "get_workflow_aggregates",
        body: { group_by_status: true, select_count: true, status: ["PENDING", "ENQUEUED"] },
      });
      const pending = aggregates.output.reduce((sum, row) => sum + (row.count ?? 0), 0);
      const alert =
        policy.alert_pending_threshold !== null && pending > policy.alert_pending_threshold;
      const desired =
        policy.target_queue_depth === null
          ? null
          : Math.max(
              policy.min_executors,
              Math.min(policy.max_executors, Math.ceil(pending / policy.target_queue_depth)),
            );
      await this.repository.control.observePolicy(policy.application_id, {
        observedAt: new Date().toISOString(),
        pending,
        alert,
        desiredExecutors: desired,
      });
      if (alert) {
        try {
          await this.router.request(
            policy.application_id,
            {
              type: "alert",
              name: "pending_workflows",
              message: `Pending workflow count: ${pending}`,
              metadata: { pending: String(pending) },
            },
            { actor: "control-plane:policy" },
          );
        } catch (error) {
          this.warn(`Alert: ${String(error)}`);
        }
      }
    } catch (error) {
      this.warn(`Policy observation: ${String(error)}`);
    }
  }
}
