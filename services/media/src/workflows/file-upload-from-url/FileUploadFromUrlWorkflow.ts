import { createHash } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  retryDurableOperation,
  retryCheckpointedOperation,
  toOperationError,
  ChildWorkflowStep,
  DBOS,
  InjectBroker,
  Policy,
  ServiceBroker,
  Workflow,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import type { RunScriptContext } from "../../kernel/types.js";
import { TransactionalStep } from "../MediaTransactionalStep.js";

import { validateUploadUrls } from "../../infrastructure/url-upload/validation.js";
import type {
  FileUploadFromUrlInput,
  FileUploadFromUrlResult,
  FileUploadFromUrlItemStartInput,
} from "./dto/index.js";
import {
  UrlUploadJobCreateScript,
  UrlUploadAdmissionReadScript,
  UrlUploadAdmissionCommitScript,
} from "./scripts/UrlUploadJobScripts.js";
@Injectable()
export class FileUploadFromUrlWorkflow extends BrokerWorkflows {
  constructor(
    @InjectBroker("media") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }
  get transactionKernel() {
    return this.kernel;
  }
  @Workflow("fileUploadFromUrl")
  @Policy<FileUploadFromUrlInput>({
    resource: "project.data",
    action: "write",
    organizationId: (_, input) => input.context.organizationId,
    domain: (_, input) => `project:${input.context.projectId}`,
  })
  async run(
    input: FileUploadFromUrlInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<FileUploadFromUrlResult> {
    const validated = validateUploadUrls(input.urls);
    if (validated.userErrors.length || !/^[a-zA-Z0-9_-]{1,128}$/.test(input.requestKey)) {
      throw new Error("INVALID_URL_UPLOAD_INPUT");
    }
    const digest = createHash("sha256")
      .update(
        JSON.stringify([input.context.organizationId, input.context.projectId, input.requestKey]),
      )
      .digest("hex");
    const jobId = `${digest.slice(0, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}-${digest.slice(16, 20)}-${digest.slice(20, 32)}`;
    let created: boolean;
    try {
      created = await retryDurableOperation(() =>
        this.create({ ...input, urls: validated.urls }, jobId),
      );
    } catch (error) {
      const failure = toOperationError(error);
      if (failure.code === "IDEMPOTENCY_CONFLICT") {
        return {
          jobId: null,
          userErrors: [
            { code: failure.code, message: failure.message, field: ["input", "requestKey"] },
          ],
        };
      }
      throw error;
    }
    if (!created) {
      // The job creator alone enqueues the items. Another staff member
      // waits for the stored admission completion without starting the children again.
      while (!(await retryCheckpointedOperation(() => this.isAdmitted(input.context, jobId)))) {
        await DBOS.sleep(250);
      }
      return { jobId, userErrors: [] };
    }
    // Durable admission ends after the items are enqueued, not after downloading.
    for (const [position, sourceUrl] of validated.urls.entries()) {
      await retryCheckpointedOperation(() =>
        this.enqueue(
          { jobId, position, sourceUrl, itemKey: `${jobId}:${position}`, context: input.context },
          workflowContext,
        ),
      );
    }
    await retryDurableOperation(() => this.markAdmitted(input.context, jobId));
    return { jobId, userErrors: [] };
  }
  private async isAdmitted(context: RunScriptContext, jobId: string) {
    const job = await this.kernel.runScript(UrlUploadAdmissionReadScript, { jobId }, context);
    if (!job) {
      throw new Error("URL_UPLOAD_JOB_NOT_FOUND");
    }
    return job.admitted;
  }
  @TransactionalStep()
  private markAdmitted(context: RunScriptContext, jobId: string) {
    return this.kernel.runScript(UrlUploadAdmissionCommitScript, { jobId }, context);
  }
  @TransactionalStep()
  private create(input: FileUploadFromUrlInput, jobId: string) {
    return this.kernel.runScript(
      UrlUploadJobCreateScript,
      { jobId, urls: input.urls, workflowId: DBOS.workflowID! },
      input.context,
    );
  }
  @ChildWorkflowStep()
  private enqueue(
    input: FileUploadFromUrlItemStartInput,
    workflowContext?: WorkflowExecutionContext,
  ) {
    return this.broker.startWorkflow(
      "media.fileUploadFromUrlItem",
      input,
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "item",
        callId: String(input.position),
      },
      { workflowContext },
    );
  }
}
