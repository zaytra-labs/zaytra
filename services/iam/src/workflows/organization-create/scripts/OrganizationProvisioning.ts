import type { Kernel } from "../../../kernel/Kernel.js";
import type { IamAccountScriptContext } from "../../../kernel/types.js";
import { sql } from "drizzle-orm";
import type { CommandApplicationFact } from "@zaytra/event-contracts";
import { RetryableError, type WorkflowExecutionContext } from "@zaytra/service-runtime";
import { install, hasInstancePolicy } from "../../../repositories/organization/capacity.js";
import { LimitsService, type Snapshot } from "@zaytra/service-config";
import { iamGauges } from "../../../gauges.js";
import { v7 as uuidv7 } from "uuid";
import type { OrganizationCreateParams, OrganizationCreateResult } from "../dto/index.js";
import {
  OrganizationCreateCompensateScript,
  OrganizationCreateScript,
  OrganizationFinishProvisioningScript,
} from "./index.js";

export type InitialAssignment =
  | { iam: Snapshot; rejection?: never }
  | {
      iam?: never;
      rejection:
        | "UNKNOWN_PROFILE"
        | "VALUE_ABOVE_CEILING"
        | "INVALID_GAUGE"
        | "LIMIT_EXCEEDED"
        | "POLICY_UNAVAILABLE";
    };

/** The caller provides the transaction and its verified account context. */
export class OrganizationProvisioning {
  constructor(private readonly kernel: Kernel) {}
  async hasPolicy(instance: string) {
    return hasInstancePolicy(this.kernel.repository.txManager.getConnection(), instance);
  }
  async installInstance(snapshot: Snapshot, instance: string) {
    await install(this.kernel.repository.txManager.getConnection(), snapshot, instance, "instance");
  }
  initial(ctx: WorkflowExecutionContext) {
    return this.kernel.repository.commandResults.read<InitialAssignment>(
      ctx,
      "organizationCreate.policy",
    );
  }
  saveInitial(snapshot: InitialAssignment, ctx: WorkflowExecutionContext) {
    return this.kernel.repository.commandResults.once(
      ctx,
      "organizationCreate.policy",
      async (): Promise<InitialAssignment> => {
        if (snapshot.rejection) {
          return { rejection: snapshot.rejection };
        }
        // A deterministic refusal must take the existing cancellation path before Media setup.
        const initial = new LimitsService("iam", iamGauges);
        const error = initial.admission(snapshot.iam, "iam.members", 0);
        if (error) {
          return { rejection: error };
        }
        return { iam: snapshot.iam };
      },
    );
  }
  async application(ctx: WorkflowExecutionContext) {
    return (await this.kernel.repository.commandResults.read<CommandApplicationFact>(
      ctx,
      "organizationCreate.application",
    ))!.value;
  }
  cancelLocal(
    organizationId: string,
    context: IamAccountScriptContext,
    registry?: WorkflowExecutionContext,
  ) {
    return this.kernel.repository.commandResults.once(
      registry,
      "organizationCreate.cancel",
      async () => {
        await this.kernel.runScript(
          OrganizationCreateCompensateScript,
          { organizationId },
          context,
        );
        return true;
      },
    );
  }
  decide(
    organizationId: string,
    context: IamAccountScriptContext,
    confirm: boolean,
    registry?: WorkflowExecutionContext,
  ) {
    return this.kernel.repository.commandResults.once<OrganizationCreateResult["organization"]>(
      registry,
      "organizationCreate.decision",
      async () => {
        const repo = this.kernel.repository;
        const tx = repo.txManager.getConnection();
        const pending = await tx.execute(
          sql`select from iam.organization where id=${organizationId} and provision_id=${registry!.commandId} and lifecycle_state='PROVISIONING' for update`,
        );
        if (!pending.rows.length) {
          throw Error("Stale provision");
        }
        if (confirm) {
          const saved = await repo.commandResults.read<InitialAssignment>(
            registry,
            "organizationCreate.policy",
          );
          if (!saved?.value.iam) {
            throw Error("Missing initial policy");
          }
          const installed = await install(tx, saved.value.iam, organizationId, "organization");
          if (!new LimitsService("iam", iamGauges).evaluate(installed, "iam.projects")) {
            throw new RetryableError("POLICY_UNAVAILABLE");
          }
          await repo.commandResults.once(registry, "organizationCreate.application", () =>
            repo.commandResults.application({ type: "Organization", id: organizationId }, [0]),
          );
          return this.kernel.runScript(
            OrganizationFinishProvisioningScript,
            { organizationId },
            context,
          );
        }
        await tx.execute(
          sql`update iam.organization set lifecycle_state='CANCELLING' where id=${organizationId}`,
        );
        await this.kernel.repository.organization.assertCancellable(organizationId);
        return null;
      },
    );
  }
  generateOrganizationId(ctx?: WorkflowExecutionContext) {
    return this.kernel.repository.commandResults.once(
      ctx,
      "organizationCreate.identity",
      async () => uuidv7(),
    );
  }
  async confirmed(ctx?: WorkflowExecutionContext) {
    return await this.kernel.repository.commandResults.read<
      OrganizationCreateResult["organization"]
    >(ctx, "organizationCreate.decision");
  }
  createOrganization(
    input: OrganizationCreateParams,
    organizationId: string,
    context: IamAccountScriptContext,
    registry?: WorkflowExecutionContext,
  ): Promise<OrganizationCreateResult> {
    return this.kernel.repository.commandResults.once(registry, "organizationCreate", () =>
      this.kernel.runScript(OrganizationCreateScript, { ...input, organizationId }, context),
    );
  }
}
