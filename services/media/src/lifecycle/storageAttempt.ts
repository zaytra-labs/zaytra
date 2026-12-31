import type { DeleteObjectParams, S3Client } from "../infrastructure/S3Client.js";
import { classifyError } from "../utils/classifyError.js";
import type { DeletionErrorCode } from "../types/deletion.js";

// The step outlives the request budget so the transport aborts before a
// workflow timeout. Only the workflow may schedule another authorized attempt.
const requestBudgetMs = 60_000;
const leaseMarginMs = 30_000;
export const storageStep = {
  timeoutMs: requestBudgetMs + leaseMarginMs,
  retriesAllowed: false,
};

export type StorageAuthorization = { requestId: string | null; remainingMs: number };
export type StorageOutcome =
  | { kind: "deleted" }
  | { kind: "lost" }
  | { kind: "rejected"; code: DeletionErrorCode; requestId: string | null };

/** Start the monotonic timer before acquiring the file lock. Subtracting the
 * entire round trip (including commit) is conservative even with clock skew. */
export async function storageAttempt(
  storage: S3Client,
  object: DeleteObjectParams,
  authorization: StorageAuthorization,
  started: number,
): Promise<StorageOutcome> {
  const now = performance.now();
  const deadline = started + Math.min(requestBudgetMs, authorization.remainingMs - leaseMarginMs);
  if (!Number.isFinite(deadline) || deadline <= now) {
    return { kind: "lost" };
  }
  try {
    await storage.deleteObjectOnce(object, deadline);
    return { kind: "deleted" };
  } catch (error) {
    const { requestId } = authorization;
    if (classifyError(error) === "FATAL") {
      return { kind: "rejected", code: "FATAL", requestId };
    }
    const code = (error as { code?: string })?.code;
    if (code && ["SlowDown", "Throttling", "ServiceUnavailable"].includes(code)) {
      return { kind: "rejected", code: "RETRYABLE", requestId };
    }
    if (code === "AmbiguousServiceUnavailable") {
      // A retry is safe, but no rejection may undo this possible removal.
      return { kind: "rejected", code: "RETRYABLE", requestId: null };
    }
    throw error;
  }
}
