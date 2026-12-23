import type { AdminContextClaims } from "@zaytra/request-context";
import type { Kernel } from "../kernel/Kernel.js";
import type { User } from "../repositories/index.js";
import type { Loader } from "../loaders/Loader.js";
import type { BrokerCallContext } from "@zaytra/service-runtime";
import type { WorkflowExecutionContext } from "@zaytra/service-runtime";

/**
 * Request headers needed for session tracking (IP, User-Agent).
 */
export interface RequestHeaders {
  userAgent?: string;
  ipAddress?: string;
}

export interface DeferredApplicationAdminSideEffects {
  appliedDiff?: import("../services/ApplicationAuthAdminAuditPort.js").ApplicationAuthAdminAuditSafeDiff;
  readonly invalidations: Array<{
    kind: "application" | "client" | "user";
    applicationId: string;
    clientId?: string;
    userId?: string;
  }>;
  readonly statusChanges: Array<{
    applicationId: string;
    organizationId: string;
    applicationUserId: string;
    previousStatus: "active" | "blocked";
    status: "active" | "blocked";
    changedAt: string;
  }>;
}

/**
 * Unified service context for IAM service.
 * Contains all request-scoped data available throughout request lifecycle.
 */
export interface ServiceContext {
  /** Unique request identifier */
  requestId: string;
  /** Stable timestamp assigned once at the HTTP boundary. */
  requestTimestamp: number;
  /** Kernel for business logic */
  kernel: Kernel;
  /** Current authenticated user (null if not authenticated) */
  currentUser: {
    /** Current user data */
    data: User | null;
    /** Current user ID */
    id: string;
    /** Current session ID (from JWT sid claim) */
    sessionId: string | null;
  } | null;
  /** Verified authorization claims issued by the Admin Gateway. */
  adminContext?: AdminContextClaims;
  /** Data loaders for batch loading */
  loaders: Loader;
  /** Request headers for session tracking */
  requestHeaders: RequestHeaders;
  /** Trusted context injected by ServiceBroker for broker-originated calls. */
  brokerCallContext?: BrokerCallContext;
  workflowExecution?: WorkflowExecutionContext;
  /** Minimal verified identity restored for durable workflow authorization. */
  workflowAuthorization?: WorkflowExecutionContext["authorization"];
  /** Aggregate workflow owns checkpointing and post-commit publication of these effects. */
  deferredApplicationAdminSideEffects?: DeferredApplicationAdminSideEffects;
}
