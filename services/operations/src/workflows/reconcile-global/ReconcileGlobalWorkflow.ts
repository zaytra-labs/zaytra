import { Injectable, Inject } from "@nestjs/common";
import {
  BrokerWorkflows,
  InjectBroker,
  ServiceBroker,
  Workflow,
  ChildWorkflowStep,
  SideEffectStep,
  WorkflowStep,
} from "@zaytra/service-runtime";
import type { Snapshot } from "@zaytra/service-config";
import {
  type Installation,
  acknowledge,
  failDelivery,
  deliveryPage,
  deliveryError,
} from "../../kernel/Delivery.js";
import { Kernel, type AssignmentEvent, type AssignmentRow } from "../../kernel/Kernel.js";
import { publishAssignment } from "../../kernel/assignmentPublication.js";
import type { TargetStatus } from "../../kernel/TargetStatus.js";
import { CommandEffects, TransactionalStep } from "../OperationsTransactionalStep.js";
import { outstandingAssignments, settleAssignment } from "../../kernel/AssignmentReceipts.js";
import {
  pendingInstance,
  deliverInstance,
  recordInstanceDelivery,
  type InstanceDelivery,
  type InstanceReply,
} from "../../kernel/Instance.js";
import { deliverBatch } from "./deliverBatch.js";

const FANOUT = 8;
@Injectable()
export class ReconcileGlobalWorkflow extends BrokerWorkflows {
  constructor(
    @InjectBroker("operations") broker: ServiceBroker,
    @Inject(Kernel) readonly transactionKernel: Kernel,
  ) {
    super(broker);
  }
  @Workflow("reconcileGlobal")
  async run() {
    let targetCursor: string | undefined;
    for (;;) {
      const rows = await this.assignments(targetCursor);
      if (!rows.length) {
        break;
      }
      const statuses = await this.statuses(rows);
      for (const [index, row] of rows.entries()) {
        await this.syncAssignment(row, statuses[index]!);
      }
      targetCursor = rows[rows.length - 1]!.target;
    }
    let cursor: Snapshot | undefined;
    for (;;) {
      const targets = await this.targets(cursor);
      if (!targets.length) {
        break;
      }
      for (let start = 0; start < targets.length; start += FANOUT) {
        const batch = targets.slice(start, start + FANOUT);
        const results = await this.deliver(batch);
        for (const [index, s] of batch.entries()) {
          const outcome = results[index]!;
          if (outcome.reply) {
            try {
              await this.confirm(s, outcome.reply);
            } catch (error) {
              await this.fail(s, deliveryError(error, "CONFIRMATION_FAILED"));
            }
          } else {
            await this.fail(s, outcome.error ?? "INVALID_REPORT");
          }
        }
      }
      cursor = targets[targets.length - 1];
    }
    // Domain schedules and the last installed settings are reconciled via
    // checkpointed steps. No IAM call runs inside a database transaction.
    for (const item of await this.instanceTasks()) {
      await this.recordInstance(item, await this.deliverInstance(item));
    }
  }
  @WorkflowStep()
  private instanceTasks() {
    return pendingInstance(this.transactionKernel);
  }
  @SideEffectStep()
  private deliverInstance(item: InstanceDelivery) {
    return deliverInstance(this.broker, item);
  }
  @TransactionalStep()
  private recordInstance(item: InstanceDelivery, result: InstanceReply) {
    return recordInstanceDelivery(this.transactionKernel, item, result);
  }

  private async syncAssignment(row: AssignmentRow, state: TargetStatus) {
    if (!("provision" in state)) {
      await this.activationError(
        row,
        state.status === "unavailable" ? "ACTIVATION_UNAVAILABLE" : "TARGET_MISSING",
      );
      return;
    }
    if (row.provision && row.provision !== state.provision) {
      await this.activationError(row, "PROVISION_MISMATCH");
      return;
    }
    if (state.status === "pending") {
      return;
    }
    // A scan can miss PURGING entirely. Fence delivery before any external publication,
    // including the initial event, even when the first observation is already terminal.
    if (state.status === "purging" || (state.status === "closed" && state.activated)) {
      if (!row.purging) {
        await this.activationError(row, "PURGING", true);
      }
      if (state.status === "purging") {
        return;
      }
    }
    if (
      state.status === "active" &&
      (!row.active || row.activation_error) &&
      !(await this.activate(row))
    ) {
      return;
    }
    if (
      row.initial_event &&
      (state.status === "active" || (state.status === "closed" && state.activated))
    ) {
      try {
        await this.publish(row.initial_event);
      } catch {
        await this.activationError(row, "PUBLICATION_UNAVAILABLE", state.status === "closed");
        return;
      }
      await this.initialPublished(row.initial_event);
    }
    if (state.status !== "closed") {
      return;
    }
    if (!state.activated) {
      await this.retire(row);
      return;
    }
    // A purged organization may still have a committed assignment whose
    // publication acknowledgement was lost. Resume only those publications.
    const kernel = this.transactionKernel;
    for (const { event, requestHash } of await this.outstanding(row.target)) {
      const effects = new CommandEffects(kernel, {
        callerService: "operations",
        scope: { kind: "instance", instanceId: kernel.instance },
        commandId: event.id,
        requestHash,
      });
      try {
        await effects.run("publish", () => this.publish(event));
      } catch {
        await this.activationError(row, "PUBLICATION_UNAVAILABLE", true);
        return;
      }
    }
    await this.settle(row);
  }
  @WorkflowStep()
  private outstanding(target: string) {
    return outstandingAssignments(this.transactionKernel, target);
  }
  @TransactionalStep()
  private settle(row: AssignmentRow) {
    return settleAssignment(this.transactionKernel, row);
  }
  @WorkflowStep()
  private assignments(after?: string) {
    return this.transactionKernel.assignments(after, FANOUT);
  }
  @SideEffectStep()
  private statuses(rows: AssignmentRow[]): Promise<TargetStatus[]> {
    return Promise.all(
      rows.map(async (row): Promise<TargetStatus> => {
        try {
          return await this.broker.call<TargetStatus>("iam.entitlementTarget", {
            target: row.target,
          });
        } catch {
          return { status: "unavailable" };
        }
      }),
    );
  }
  @TransactionalStep()
  private retire(row: AssignmentRow) {
    return this.transactionKernel.retire(row);
  }
  @TransactionalStep()
  private activationError(row: AssignmentRow, error: string, purging = false) {
    return this.transactionKernel.activationError(row, error, purging);
  }
  @TransactionalStep()
  private activate(row: AssignmentRow) {
    return this.transactionKernel.activate(row);
  }
  @ChildWorkflowStep()
  private publish(event: AssignmentEvent) {
    return publishAssignment(this.broker, event);
  }
  @TransactionalStep()
  private initialPublished(event: AssignmentEvent) {
    return this.transactionKernel.initialPublished(event);
  }
  @WorkflowStep()
  private targets(after?: Snapshot) {
    return deliveryPage(this.transactionKernel, after);
  }
  @SideEffectStep()
  private deliver(batch: Snapshot[]) {
    return deliverBatch(this.broker, batch);
  }
  @TransactionalStep()
  private confirm(s: Snapshot, r: Installation) {
    return acknowledge(this.transactionKernel, s, r);
  }
  @TransactionalStep()
  private fail(s: Snapshot, error: string) {
    return failDelivery(this.transactionKernel, s, error);
  }
}
