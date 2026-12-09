import { createModalStackHook } from "@/layouts/modals";
import type { IModalStackPayload } from "@/layouts/modals/types";

export const AUDIT_LOG_MODAL_TYPE = "audit-log";

export interface AuditLogModalPayload extends IModalStackPayload {
  entityId: string;
  entityName: string;
}

declare module "@/layouts/modals" {
  interface ModalStackPayloads {
    [AUDIT_LOG_MODAL_TYPE]: AuditLogModalPayload;
  }
}

export const useAuditLogModal = createModalStackHook(AUDIT_LOG_MODAL_TYPE);
