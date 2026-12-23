import { aggregateMutationAudit, type CommandApplicationFact } from "@zaytra/event-contracts";
import { emitPlatformEvent } from "@zaytra/service-runtime/platform";
import {
  ChildWorkflowStep,
  eventWorkflowContext,
  retryCheckpointedOperation,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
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
  async run(input: AppSecretRevokeInput, context?: WorkflowExecutionContext) {
    const requestId = DBOS.workflowID!;
    const gates = await this.gates(input);
    let application: CommandApplicationFact | undefined;
    try {
      for (const gate of gates) {
        const closed = await this.close(input, gate, requestId);
        if (!closed.closedByRequest || closed.blockers.length) {
          return { revoked: false };
        }
      }
      application = await this.revoke(input);
    } finally {
      for (const gate of gates) {
        await this.reopen(input, gate, requestId);
      }
    }
    if (application) {
      await this.publish(application, input.organizationId, input.projectId, input.userId, context);
    }
    return { revoked: true };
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
  private async revoke(input: AppSecretRevokeInput) {
    const installation = await this.repository.installation.findById(input.installationId);
    // Revoking is idempotent: an absent installation holds no secret to revoke.
    if (!installation) {
      return;
    }
    if (
      installation.projectId !== input.projectId ||
      installation.organizationId !== input.organizationId
    ) {
      throw new Error("Invalid installation scope");
    }
    if (!(await this.repository.secret.revoke(input.installationId, input.appCode, input.name))) {
      return;
    }
    return this.repository.commandResults.application(
      { type: "AppInstallation", id: input.installationId },
      [0],
    );
  }
  @ChildWorkflowStep()
  private publish(
    application: CommandApplicationFact,
    organizationId: string,
    projectId: string,
    userId: string | undefined,
    ctx?: WorkflowExecutionContext,
  ) {
    // The secret is already revoked and a repeated request finds nothing to record, so this
    // workflow is the only publisher of the fact. Wait out a temporary Events outage.
    return retryCheckpointedOperation(() =>
      this.emitRevoked(application, organizationId, projectId, userId, ctx),
    );
  }

  private emitRevoked(
    application: CommandApplicationFact,
    organizationId: string,
    projectId: string,
    userId: string | undefined,
    ctx?: WorkflowExecutionContext,
  ) {
    const subject = application.subject;
    const eventType = "installationSecretRevoked";
    return emitPlatformEvent(
      this.broker,
      {
        eventType,
        subject,
        payload: { projectId },
        context: { organizationId },
        actor: userId ? { type: "user", id: userId } : { type: "service", id: "apps" },
        emitKey: subject.id,
        audit: aggregateMutationAudit(eventType, {
          projectId,
          command: "secretRevoke",
          action: "UPDATE",
          aggregate: subject,
          applications: [application],
          operations: [
            {
              position: 0,
              type: "secretRevoke",
              action: "UPDATE",
              target: subject,
              changes: [{ kind: "REMOVE", path: "secrets.*", before: { state: "OMITTED" } }],
            },
          ],
        }),
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "revokeAudit",
        callId: subject.id,
        organizationId,
      },
      { workflowContext: eventWorkflowContext(organizationId, ctx) },
    );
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
