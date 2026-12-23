import { GraphQLError } from "graphql";
import type { AdminContextClaims, ContextProject, ContextUser } from "@zaytra/request-context";
import type { WorkflowExecutionContext } from "@zaytra/service-runtime";
import type { Kernel } from "../kernel/Kernel.js";
import type { Loader } from "../loaders/Loader.js";

/**
 * Context initialization options
 */
export interface ServiceContextOptions {
  requestId: string;
  requestTimestamp?: number;
  kernel: Kernel;
  loaders: Loader;
  /** Current project - required for all operations */
  project?: ContextProject;
  /** Authenticated user for admin API */
  user?: ContextUser;
  /** Verified authorization claims issued by the Admin Gateway */
  adminContext?: AdminContextClaims;
  workflowExecution?: WorkflowExecutionContext;
  /** Current locale */
  locale?: string;
}

/**
 * Unified service context for media service.
 * Contains all request-scoped data available throughout request lifecycle.
 */
export class ServiceContext {
  /** Unique request identifier */
  readonly requestId: string;
  readonly requestTimestamp: number;
  /** Kernel for business logic */
  readonly kernel: Kernel;
  /** DataLoaders for efficient batched data fetching */
  readonly loaders: Loader;
  /** Verified authorization claims issued by the Admin Gateway */
  readonly adminContext?: AdminContextClaims;
  readonly workflowExecution?: WorkflowExecutionContext;
  /** Current locale */
  readonly locale?: string;

  private _project?: ContextProject;
  private _user?: ContextUser;

  constructor(options: ServiceContextOptions) {
    this.requestId = options.requestId;
    this.requestTimestamp = options.requestTimestamp ?? Date.now();
    this.kernel = options.kernel;
    this.loaders = options.loaders;
    this.adminContext = options.adminContext;
    this.workflowExecution = options.workflowExecution;
    this.locale = options.locale;
    this._project = options.project;
    this._user = options.user;
  }

  /** Current project context */
  get project(): ContextProject {
    if (!this._project) {
      throw unauthenticated("Project not available in context");
    }
    return this._project;
  }

  /** Current user context */
  get user(): ContextUser {
    if (!this._user) {
      throw unauthenticated("User not available in context");
    }
    return this._user;
  }

  /** Check if project is available */
  get hasProject(): boolean {
    return !!this._project;
  }

  /** Check if user is available */
  get hasUser(): boolean {
    return !!this._user;
  }
}

/** A request without a verified session or a selected project. */
function unauthenticated(message: string) {
  return new GraphQLError(message, { extensions: { code: "UNAUTHENTICATED" } });
}
