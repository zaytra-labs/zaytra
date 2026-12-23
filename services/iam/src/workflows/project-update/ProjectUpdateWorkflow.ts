import { CommandEffects } from "../CommandEffects.js";
import { Inject, Injectable } from "@nestjs/common";
import type { AggregateMutationAuditChange } from "@zaytra/event-contracts";
import {
  BrokerWorkflows,
  ChildWorkflowStep,
  InjectBroker,
  ServiceBroker,
  Workflow,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import { TransactionalStep } from "../IamTransactionalStep.js";
import {
  bindMutationPolicy,
  mutationPolicies,
  type MutationPermission,
} from "../mutationAuthorization.js";
import { publishProject } from "../../services/project/projectLifecycleEvents.js";
import type { IamRunScriptContext } from "../../kernel/types.js";
import { invalidIdentity } from "../../services/project/projectErrors.js";
import { projectIdentitySchema } from "../../services/project/projectIdentity.js";
import {
  identityPath,
  type ProjectUpdateWorkflowInput,
  type ProjectUpdateResult,
  type ProjectUpdateStepResult,
} from "./dto/index.js";
import { ProjectUpdateScript } from "./scripts/ProjectUpdateScript.js";

@Injectable()
export class ProjectUpdateWorkflow extends BrokerWorkflows<
  ProjectUpdateWorkflowInput,
  ProjectUpdateResult
> {
  constructor(
    @InjectBroker("iam") broker: ServiceBroker,
    @Inject(Kernel) readonly transactionKernel: Kernel,
  ) {
    super(broker);
  }

  @Workflow("projectUpdate", {
    execution: "queued",
    queue: "aggregate_mutations",
    group: "mutations",
  })
  async run(
    input: ProjectUpdateWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<ProjectUpdateResult> {
    const access = bindMutationPolicy(mutationPolicies.projectUpdate, input, workflowContext);
    const { identity, ...context } = input;
    const parsed = projectIdentitySchema.safeParse(identity);
    if (!parsed.success) {
      return invalidIdentity(parsed.error, identityPath);
    }
    return this.transactionKernel.runWithWorkflowContext(
      context,
      async () => {
        const { result, changes, application } = await this.update(
          context,
          parsed.data,
          access,
          workflowContext,
        );
        if (application) {
          await new CommandEffects(this.transactionKernel, workflowContext).run("publish", () =>
            this.publish(context, changes, application, workflowContext),
          );
        }
        return result;
      },
      workflowContext,
    );
  }

  @TransactionalStep()
  private update(
    context: IamRunScriptContext,
    identity: ProjectUpdateWorkflowInput["identity"],
    access: MutationPermission,
    registry?: WorkflowExecutionContext,
  ): Promise<
    ProjectUpdateStepResult & {
      application?: import("@zaytra/event-contracts").CommandApplicationFact;
    }
  > {
    return this.transactionKernel.repository.commandResults.once(
      registry,
      "projectUpdate",
      async () => {
        const result = await this.transactionKernel.runScript(
          ProjectUpdateScript,
          { context, identity, access },
          context,
        );
        const application = result.changes.length
          ? await this.transactionKernel.repository.commandResults.application(
              { type: "Project", id: context.projectId },
              [0],
            )
          : undefined;
        return { ...result, organizationId: context.organizationId, application };
      },
    );
  }

  @ChildWorkflowStep()
  private publish(
    context: IamRunScriptContext,
    changes: readonly AggregateMutationAuditChange[],
    application: import("@zaytra/event-contracts").CommandApplicationFact,
    workflowContext?: WorkflowExecutionContext,
  ) {
    return publishProject(
      this.broker,
      context,
      { eventType: "projectUpdated", changes },
      application,
      workflowContext,
    );
  }
}
