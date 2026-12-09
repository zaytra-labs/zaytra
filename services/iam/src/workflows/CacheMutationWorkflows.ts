import { eq } from "drizzle-orm";
import { Invalidates, iamTags } from "@zaytra/cache";
import { user, organization } from "../repositories/models/index.js";
import { Injectable } from "@nestjs/common";
import { BrokerWorkflows, InjectBroker, ServiceBroker, Workflow } from "@zaytra/service-runtime";
import type { IAM } from "@zaytra/broker-contracts";
import { Kernel } from "../kernel/Kernel.js";
import { TransactionalStep } from "./IamTransactionalStep.js";
import { ProjectAccessProvisionScript } from "../scripts/organization/ProjectAccessProvisionScript.js";
import { ProjectAccessRemoveScript } from "../scripts/organization/ProjectAccessRemoveScript.js";
export interface SessionRevokeInput {
  userId: string;
  operation: "self" | "one" | "all" | "other";
  sessionId?: string;
}
abstract class CacheMutationWorkflow extends BrokerWorkflows {
  get transactionKernel(): Kernel {
    return Kernel.getInstance();
  }
}
@Injectable()
export class SessionRevokeWorkflow extends CacheMutationWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }
  @Workflow("sessionRevoke")
  async run(input: SessionRevokeInput): Promise<number> {
    return this.deleteSessions(input);
  }
  @TransactionalStep()
  private async deleteSessions(input: SessionRevokeInput): Promise<number> {
    const repository = this.transactionKernel.repository.authSession.forPlatform();
    if (input.operation === "all") return repository.revokeAllSessions(input.userId);
    if (!input.sessionId) throw new Error("SESSION_ID_REQUIRED");
    if (input.operation === "other")
      return repository.revokeOtherSessions(input.userId, input.sessionId);
    return Number(await repository.revokeSession(input.userId, input.sessionId));
  }
}
@Injectable()
export class ProjectAccessProvisionWorkflow extends CacheMutationWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }
  @Workflow("projectAccessProvision")
  async run(input: IAM.ProvisionProjectAccessParams): Promise<IAM.ProvisionProjectAccessResult> {
    return this.provision(input);
  }
  @TransactionalStep()
  private provision(
    input: IAM.ProvisionProjectAccessParams,
  ): Promise<IAM.ProvisionProjectAccessResult> {
    return this.transactionKernel.runScript(ProjectAccessProvisionScript, input);
  }
}
@Injectable()
export class ProjectAccessRemoveWorkflow extends CacheMutationWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }
  @Workflow("projectAccessRemove")
  async run(input: IAM.RemoveProjectAccessParams): Promise<IAM.RemoveProjectAccessResult> {
    return this.remove(input);
  }
  @TransactionalStep()
  private remove(input: IAM.RemoveProjectAccessParams): Promise<IAM.RemoveProjectAccessResult> {
    return this.transactionKernel.runScript(ProjectAccessRemoveScript, input);
  }
}

@Injectable()
export class IAMFileReferencesCleanupWorkflow extends CacheMutationWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }
  @Workflow("fileReferencesCleanup")
  async run(input: { fileId: string }): Promise<void> {
    await this.cleanup(input.fileId);
  }
  @TransactionalStep()
  @Invalidates(
    ({ result }: { args: [string]; result: { users: string[]; organizations: string[] } }) => [
      ...result.users.map(iamTags.user),
      ...result.organizations.map(iamTags.org),
    ],
  )
  private async cleanup(fileId: string): Promise<{ users: string[]; organizations: string[] }> {
    const tx = this.transactionKernel.repository.txManager.getConnection();
    const organizations = await tx
      .update(organization)
      .set({ logoId: null })
      .where(eq(organization.logoId, fileId))
      .returning({ id: organization.id });
    const users = await tx
      .update(user)
      .set({ image: null })
      .where(eq(user.image, fileId))
      .returning({ id: user.id });
    return { users: users.map((row) => row.id), organizations: organizations.map((row) => row.id) };
  }
}
@Injectable()
export class UserSetAdminWorkflow extends CacheMutationWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }
  @Workflow("userSetAdmin")
  async run(input: { userId: string; admin: boolean }): Promise<void> {
    await this.update(input);
  }
  @TransactionalStep()
  private async update(input: { userId: string; admin: boolean }): Promise<void> {
    await this.transactionKernel.repository.user.setAdmin(input.userId, input.admin);
  }
}
