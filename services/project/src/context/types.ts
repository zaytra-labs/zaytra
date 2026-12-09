import type { AdminContextClaims } from "@zaytra/request-context";
import type { Kernel } from "../kernel/Kernel.js";
import type { Loader } from "../loaders/Loader.js";
import type { Project } from "../repositories/index.js";

/**
 * Project entity
 */
export type ContextProject = Project;

/**
 * User entity from context
 */
export interface ContextUser {
  id: string;
}

/**
 * Context initialization options
 */
export interface ServiceContextOptions {
  requestId: string;
  /** Timestamp assigned at the HTTP boundary for workflow idempotency. */
  requestTimestamp?: number;
  kernel: Kernel;
  loaders: Loader;
  /** Project slug from X-Project-Name header */
  projectName?: string;
  user?: ContextUser;
  adminContext?: AdminContextClaims;
  locale?: string;
}

/**
 * Unified service context for project service.
 * Contains all request-scoped data available throughout request lifecycle.
 */
export class ServiceContext {
  /** Unique request identifier */
  readonly requestId: string;
  /** Stable Unix timestamp in milliseconds for this request. */
  readonly requestTimestamp: number;
  /** Kernel for business logic */
  readonly kernel: Kernel;
  /** DataLoaders for efficient batched data fetching */
  readonly loaders: Loader;
  /** Project slug from X-Project-Name header */
  readonly projectName?: string;
  /** Current locale for translations */
  readonly locale?: string;
  /** Verified authorization claims issued by the Admin Gateway */
  readonly adminContext?: AdminContextClaims;

  private _user?: ContextUser;

  constructor(options: ServiceContextOptions) {
    this.requestId = options.requestId;
    this.requestTimestamp = options.requestTimestamp ?? Date.now();
    this.kernel = options.kernel;
    this.loaders = options.loaders;
    this.projectName = options.projectName;
    this.locale = options.locale;
    this.adminContext = options.adminContext;
    this._user = options.user;
  }

  /** Authenticated user */
  get user(): ContextUser | undefined {
    return this._user;
  }

  /** Set current user */
  setUser(user: ContextUser): this {
    this._user = user;
    return this;
  }
}
