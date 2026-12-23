import { and, eq } from "drizzle-orm";
import { Invalidates, iamTags } from "@zaytra/cache";
import { platformUser, organization } from "../repositories/models/index.js";
import { Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  InjectBroker,
  ServiceBroker,
  Workflow,
  WorkflowStep,
  SideEffectStep,
} from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";
import { TransactionalStep } from "./IamTransactionalStep.js";
abstract class CacheMutationWorkflow extends BrokerWorkflows {
  get transactionKernel(): Kernel {
    return Kernel.getInstance();
  }
}
@Injectable()
export class IAMFileReferencesCleanupWorkflow extends CacheMutationWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }
  @Workflow("fileReferencesCleanup")
  async run(input: { fileId: string }): Promise<void> {
    const logos = await this.candidates(input.fileId);
    const released = [];
    for (const logo of logos) {
      if (logo.attachmentId && (await this.isReleased(input.fileId, logo.id, logo.attachmentId))) {
        released.push({ id: logo.id, attachmentId: logo.attachmentId });
      }
    }
    await this.cleanup(input.fileId, released);
  }
  @WorkflowStep()
  private async candidates(fileId: string) {
    return this.transactionKernel.repository.txManager
      .getConnection()
      .select({ id: organization.id, attachmentId: organization.logoAttachmentId })
      .from(organization)
      .where(eq(organization.logoId, fileId))
      .orderBy(organization.id);
  }
  @SideEffectStep()
  private async isReleased(fileId: string, organizationId: string, attachmentId: string) {
    const result = await this.broker.call<{ code: string; attachmentId: string }>(
      "media.logoAttachment",
      { fileId, organizationId, attachmentId, operation: "inspect" },
    );
    return result.code === "RELEASED" && result.attachmentId === attachmentId;
  }
  @TransactionalStep()
  @Invalidates(
    ({
      result,
    }: {
      args: [string, { id: string; attachmentId: string }[]];
      result: { users: string[]; organizations: string[] };
    }) => [...result.users.map(iamTags.user), ...result.organizations.map(iamTags.org)],
  )
  private async cleanup(
    fileId: string,
    released: { id: string; attachmentId: string }[],
  ): Promise<{ users: string[]; organizations: string[] }> {
    const tx = this.transactionKernel.repository.txManager.getConnection();
    const organizations = [];
    for (const logo of released) {
      organizations.push(
        ...(await tx
          .update(organization)
          .set({ logoId: null, logoAttachmentId: null })
          .where(
            and(
              eq(organization.id, logo.id),
              eq(organization.logoId, fileId),
              eq(organization.logoAttachmentId, logo.attachmentId),
            ),
          )
          .returning({ id: organization.id })),
      );
    }
    const users = await tx
      .update(platformUser)
      .set({ avatarFileId: null, avatarAttachmentId: null })
      .where(eq(platformUser.avatarFileId, fileId))
      .returning({ id: platformUser.id });
    return { users: users.map((row) => row.id), organizations: organizations.map((row) => row.id) };
  }
}
