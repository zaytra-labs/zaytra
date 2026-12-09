import { Inject, Injectable } from "@nestjs/common";
import type {
  AppCapabilityAdmissionCloseParams,
  AppCapabilityAdmissionCloseResult,
  AppCapabilityAdmissionReopenParams,
} from "@zaytra/app-sdk";
import {
  BrokerWorkflows,
  DBOS,
  InjectBroker,
  Workflow,
  WorkflowStep,
  type ServiceBroker,
  createTransactionalStep,
} from "@zaytra/service-runtime";
import { Repository } from "../../repositories/Repository.js";
import { AppCapabilityContracts } from "../../runtime/AppCapabilityContracts.js";

import type { AppSecretRevokeInput } from "./dto/AppSecretRevokeInput.js";
function TransactionalStep(): MethodDecorator {
  return createTransactionalStep<AppSecretRevokeWorkflow>({
    txManager: (self) => self.repository.txManager,
    dataSource: (self) => self.repository.dbosDataSource,
  });
}

interface AdmissionGate {
  readonly capability: string;
  readonly closeAction: string;
  readonly reopenAction: string;
}

/**
 * Close the admission gates of the bound capabilities before checking obligations; recovery always
 * reopens the gates of this request.
 */
@Injectable()
export class AppSecretRevokeWorkflow extends BrokerWorkflows<
  AppSecretRevokeInput,
  { revoked: boolean }
> {
  constructor(
    @InjectBroker("apps") broker: ServiceBroker,
    @Inject(Repository) readonly repository: Repository,
    @Inject(AppCapabilityContracts) private readonly contracts: AppCapabilityContracts,
  ) {
    super(broker);
  }

  @Workflow("secretRevoke", { idempotencyStrategy: "workflow" })
  async run(input: AppSecretRevokeInput) {
    const requestId = DBOS.workflowID!;
    const gates = await this.gates(input);
    try {
      for (const gate of gates) {
        const closed = await this.close(input, gate, requestId);
        if (!closed.closedByRequest || closed.blockers.length) return { revoked: false };
      }
      await this.revoke(input);
      return { revoked: true };
    } finally {
      for (const gate of gates) await this.reopen(input, gate, requestId);
    }
  }

  @TransactionalStep()
  private async gates(input: AppSecretRevokeInput): Promise<AdmissionGate[]> {
    const bindings = await this.repository.capability.listByInstallation(input.installationId);
    return [...new Set(bindings.map((binding) => binding.capability))].flatMap((capability) => {
      const admission = this.contracts.admission(capability);
      return admission
        ? [
            {
              capability,
              closeAction: admission.closeAction,
              reopenAction: admission.reopenAction,
            },
          ]
        : [];
    });
  }

  @WorkflowStep({ retry: { maxAttempts: 5, intervalSeconds: 1, backoffRate: 2 } })
  private close(input: AppSecretRevokeInput, gate: AdmissionGate, requestId: string) {
    return this.broker.call<AppCapabilityAdmissionCloseResult, AppCapabilityAdmissionCloseParams>(
      gate.closeAction,
      {
        organizationId: input.organizationId,
        projectId: input.projectId,
        installationId: input.installationId,
        capability: gate.capability,
        requestId,
        reason: "SECRET_REVOKE",
      },
    );
  }
  @TransactionalStep()
  private revoke(input: AppSecretRevokeInput) {
    return this.repository.secret.revoke(input.installationId, input.appCode, input.name);
  }
  @WorkflowStep({ retry: { maxAttempts: 20, intervalSeconds: 1, backoffRate: 2 } })
  private reopen(input: AppSecretRevokeInput, gate: AdmissionGate, requestId: string) {
    return this.broker.call<unknown, AppCapabilityAdmissionReopenParams>(gate.reopenAction, {
      organizationId: input.organizationId,
      projectId: input.projectId,
      installationId: input.installationId,
      capability: gate.capability,
      requestId,
    });
  }
}
