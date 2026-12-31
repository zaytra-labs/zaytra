import { eventWorkflowContext, type ServiceBroker } from "@zaytra/service-runtime";
import type { FileHardDeleteOutput } from "../workflows/file-hard-delete/dto/index.js";
import type { DeleteAttempt } from "../types/deletion.js";

export interface RemovalTarget {
  fileId: string;
  organizationId: string;
  generation: string;
  projectId?: string | null;
  previous?: DeleteAttempt;
  stamp?: string;
  gcAt?: string;
  storagePending?: boolean;
}

export function requestRemoval(broker: ServiceBroker, target: RemovalTarget, workflowId: string) {
  const { fileId, organizationId, generation, previous } = target;
  return broker.runWorkflow<FileHardDeleteOutput>(
    "media.fileHardDelete",
    { fileId, generation, previous, gcAt: target.gcAt, context: { organizationId } },
    {
      source: "workflow",
      workflowId,
      stepId: "removeFile",
      callId: `${fileId}:${generation}`,
      organizationId,
    },
    { workflowContext: eventWorkflowContext(organizationId) },
  );
}
