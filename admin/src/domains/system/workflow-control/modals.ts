import { createModalStackHook } from "@/layouts/modals";
import type { IModalStackPayload } from "@/layouts/modals/types";

export interface WorkflowModalPayload extends IModalStackPayload {
  workflowId: string;
}
declare module "@/layouts/modals" {
  interface ModalStackPayloads {
    "system-workflow": WorkflowModalPayload;
  }
}
export const useWorkflowModal = createModalStackHook("system-workflow");
