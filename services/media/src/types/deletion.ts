import type {
  DeletionErrorCode,
  DeletionState,
} from "../repositories/models/fileDeletionStates.js";

export type { DeletionErrorCode, DeletionState };

export interface DeleteAttempt {
  fileId: string;
  generation: string;
  attemptId: string;
  workflowId: string;
  startedAt: string;
}
export interface DeleteReceipt {
  fileId: string;
  generation: string;
  organizationId: string;
  ownerType: string;
  ownerId: string;
  appliedAt: string;
  applicationSequence: string | null;
  accepted: boolean;
}
export interface RestoreResult {
  success: boolean;
  error?: "FILE_BEING_DELETED" | "INVALID_STATE";
}
