import type { BucketCreateParams, BucketCreateResult } from "./BucketCreateDto.js";

export interface BucketCreateWorkflowInput {
  readonly params: BucketCreateParams;
  readonly context: {
    readonly projectId: string;
    readonly organizationId: string;
    readonly userId?: string;
    readonly requestId?: string;
    readonly locale?: string;
  };
}

export type BucketCreateWorkflowResult = BucketCreateResult;
