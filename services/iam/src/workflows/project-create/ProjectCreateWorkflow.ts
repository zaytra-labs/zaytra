import { CommandEffects } from "../CommandEffects.js";
import { Inject, Injectable } from "@nestjs/common";
import { v7 as uuidv7 } from "uuid";
import type { Media } from "@zaytra/broker-contracts";
import {
  BrokerWorkflows,
  ChildWorkflowStep,
  retryDurableOperation,
  InjectBroker,
  RetryableError,
  ServiceBroker,
  SideEffectNotAppliedError,
  SideEffectStep,
  Workflow,
  WorkflowStep,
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
import {
  projectCreateSchema,
  type ProjectCreateWorkflowInput,
  type ProjectCreateResult,
} from "./dto/index.js";
import { ProjectCreateScript } from "./scripts/ProjectCreateScript.js";
import { ProjectProvisioningGuardScript } from "./scripts/ProjectProvisioningScripts.js";

const PROVISION_RETRY = { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 } as const;

@Injectable()
export class ProjectCreateWorkflow extends BrokerWorkflows<
  ProjectCreateWorkflowInput,
  ProjectCreateResult
> {
  constructor(
    @InjectBroker("iam") broker: ServiceBroker,
    @Inject(Kernel) readonly transactionKernel: Kernel,
  ) {
    super(broker);
  }

  @Workflow("projectCreate")
  async run(
    input: ProjectCreateWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<ProjectCreateResult> {
    const access = bindMutationPolicy(mutationPolicies.projectCreate, input, workflowContext);
    const { identity, ...actor } = input;
    const parsed = projectCreateSchema.safeParse(identity);
    if (!parsed.success) {
      return invalidIdentity(parsed.error, ["input"]);
    }

    const context: IamRunScriptContext = {
      ...actor,
      projectId: await this.allocate(workflowContext),
    };
    return this.transactionKernel.runWithWorkflowContext(
      context,
      async () => {
        const result = await this.create(context, parsed.data, access, workflowContext);
        if (result.applied) {
          const state = await this.confirmed(workflowContext);
          if (state?.value === "cancelled") {
            await this.cancel(context, workflowContext);
            throw new Error("Project provisioning cancelled");
          }
          if (!state) {
            try {
              await new CommandEffects(this.transactionKernel, workflowContext).run(
                "provision",
                () => this.createMediaAssetGroup(context, workflowContext!.commandId!),
              );
            } catch (error) {
              const decision = await retryDurableOperation(() =>
                this.decide(context, false, workflowContext),
              );
              if (decision === "cancelled") {
                await this.cancel(context, workflowContext);
                throw error;
              }
            }
            const decision = await retryDurableOperation(() =>
              this.decide(context, true, workflowContext),
            );
            if (decision === "cancelled") {
              await this.cancel(context, workflowContext);
              throw new Error("Project closed before confirmation");
            }
          }
          const application = await this.readApplication(workflowContext);
          await new CommandEffects(this.transactionKernel, workflowContext).run("publish", () =>
            this.publish(context, parsed.data, application, workflowContext),
          );
        }
        return result;
      },
      workflowContext,
    );
  }

  @TransactionalStep()
  private allocate(ctx?: WorkflowExecutionContext) {
    return this.transactionKernel.repository.commandResults.once(
      ctx,
      "projectCreate.identity",
      async () => uuidv7(),
    );
  }

  @WorkflowStep()
  private async confirmed(ctx?: WorkflowExecutionContext) {
    return await this.transactionKernel.repository.commandResults.read<"confirmed" | "cancelled">(
      ctx,
      "projectCreate.decision",
    );
  }

  @TransactionalStep()
  private create(
    context: IamRunScriptContext,
    identity: ProjectCreateWorkflowInput["identity"],
    access: MutationPermission,
    registry?: WorkflowExecutionContext,
  ): Promise<ProjectCreateResult> {
    return this.transactionKernel.repository.commandResults.once(registry, "projectCreate", () =>
      this.transactionKernel.runScript(ProjectCreateScript, { context, identity, access }, context),
    );
  }

  private async cancel(context: IamRunScriptContext, registry?: WorkflowExecutionContext) {
    await new CommandEffects(this.transactionKernel, registry).run("removeMedia", () =>
      this.removeMedia(context, registry!.commandId!),
    );
    await retryDurableOperation(() => this.cancelLocal(context, registry));
  }
  @TransactionalStep()
  private cancelLocal(
    { organizationId, projectId }: IamRunScriptContext,
    registry?: WorkflowExecutionContext,
  ) {
    const repo = this.transactionKernel.repository;
    return repo.commandResults.once(registry, "projectCreate.cancel", async () => {
      await repo.project.cancelProvisioning(organizationId, projectId);
      return true;
    });
  }
  @TransactionalStep()
  private decide(
    context: IamRunScriptContext,
    confirm: boolean,
    registry?: WorkflowExecutionContext,
  ) {
    const { organizationId, projectId } = context;
    const repo = this.transactionKernel.repository;
    return repo.commandResults.once<"confirmed" | "cancelled">(
      registry,
      "projectCreate.decision",
      async () => {
        if (confirm && (await repo.project.finishProvisioning(organizationId, projectId))) {
          await repo.commandResults.once(registry, "projectCreate.application", async () => ({
            organizationId,
            application: await repo.commandResults.application(
              { type: "Project", id: projectId },
              [0],
            ),
          }));
          return "confirmed";
        }
        await repo.project.assertCancellable(organizationId, projectId);
        return "cancelled";
      },
    );
  }

  @SideEffectStep({
    retry: PROVISION_RETRY,
  })
  private async createMediaAssetGroup(
    context: IamRunScriptContext,
    provisionId: string,
  ): Promise<void> {
    // Recheck on each attempt. A separate completed checkpoint would replay
    // an obsolete answer if Media applied a request but its response was lost.
    const { organizationId, projectId, userId } = context;
    await this.transactionKernel.runScript(
      ProjectProvisioningGuardScript,
      { organizationId, projectId },
      context,
    );
    const target = { organizationId, projectId, userId, provisionId };
    const { assetGroup, userErrors } = await this.broker.call<
      Media.ProvisionProjectAssetGroupResult,
      Media.ProvisionProjectAssetGroupParams
    >("media.provisionProjectAssetGroup", target);
    const message = userErrors[0]?.message ?? "Failed to provision the project asset group";
    if (!assetGroup) {
      if (userErrors.some(({ code }) => code === "INTERNAL_ERROR")) {
        throw new RetryableError(message);
      }
      throw new SideEffectNotAppliedError(message);
    }
    if (
      userErrors.length ||
      assetGroup.ownerType !== "project" ||
      assetGroup.ownerId !== target.projectId
    ) {
      throw new Error(message);
    }
  }

  @SideEffectStep({ retry: PROVISION_RETRY })
  private async removeMedia(
    { projectId, organizationId, userId }: IamRunScriptContext,
    provisionId: string,
  ): Promise<void> {
    const target = { organizationId, projectId, userId, provisionId };
    const { userErrors } = await this.broker.call<
      Media.RemoveProjectAssetGroupResult,
      Media.RemoveProjectAssetGroupParams
    >("media.removeProjectAssetGroup", target);
    if (userErrors.length) {
      throw new Error(userErrors[0]?.message ?? "Failed to remove the project asset group");
    }
  }

  @TransactionalStep()
  private async readApplication(registry?: WorkflowExecutionContext) {
    const row = await this.transactionKernel.repository.commandResults.read<{
      application: import("@zaytra/event-contracts").CommandApplicationFact;
    }>(registry, "projectCreate.application");
    if (!row) {
      throw new Error("Missing project confirmation receipt");
    }
    return row.value.application;
  }

  @ChildWorkflowStep()
  private publish(
    context: IamRunScriptContext,
    identity: ProjectCreateWorkflowInput["identity"],
    application: import("@zaytra/event-contracts").CommandApplicationFact,
    workflowContext?: WorkflowExecutionContext,
  ) {
    return publishProject(
      this.broker,
      context,
      { eventType: "projectCreated", identity },
      application,
      workflowContext,
    );
  }
}
