import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import type {
  EventHandlerResponse,
  FileDeletedEvent,
  FileHardDeletedEvent,
} from "@zaytra/event-contracts";
import { EventHandler, EventHandlers, InjectBroker, ServiceBroker } from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";
import { projectBrand } from "../repositories/models/index.js";

@Injectable()
export class FileEventHandlers extends EventHandlers {
  constructor(
    @InjectBroker("project") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }

  @EventHandler("fileDeleted", { retry: { maxAttempts: 10 } })
  handleFileDeleted(params: { event: FileDeletedEvent }): Promise<EventHandlerResponse> {
    return this.cleanup(params.event.payload.fileId);
  }

  @EventHandler("fileHardDeleted", { retry: { maxAttempts: 10 } })
  handleFileHardDeleted(params: { event: FileHardDeletedEvent }): Promise<EventHandlerResponse> {
    return this.cleanup(params.event.payload.fileId);
  }

  private async cleanup(fileId: string): Promise<EventHandlerResponse> {
    try {
      await this.broker.runWorkflow(
        "project.fileReferencesCleanup",
        { fileId },
        {
          source: "workflow",
          workflowId: `project:fileReferencesCleanup:${fileId}`,
          stepId: "cleanup",
        },
      );
      this.logger.log({ fileId }, "Cleaned up project references for deleted file");
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ fileId, error: message }, "Failed to clean up project file references");
      return { success: false, error: { message, retryable: true } };
    }
  }
}
