import type { AdminContextClaims, ContextProject, ContextUser } from "@zaytra/request-context";
import type { Kernel } from "../kernel/Kernel.js";
import type { Loader } from "../loaders/Loader.js";

export interface ServiceContextOptions {
  requestId: string;
  kernel: Kernel;
  loaders: Loader;
  project?: ContextProject;
  user?: ContextUser;
  adminContext?: AdminContextClaims;
  locale?: string;
}

export class ServiceContext {
  readonly requestId: string;
  readonly kernel: Kernel;
  readonly loaders: Loader;
  readonly locale?: string;
  readonly adminContext?: AdminContextClaims;
  private readonly projectValue?: ContextProject;
  private readonly userValue?: ContextUser;

  constructor(options: ServiceContextOptions) {
    this.requestId = options.requestId;
    this.kernel = options.kernel;
    this.loaders = options.loaders;
    this.adminContext = options.adminContext;
    this.projectValue = options.project;
    this.userValue = options.user;
    this.locale = options.locale;
  }

  get project(): ContextProject {
    if (!this.projectValue) {
      throw new Error("Project is not available in context");
    }
    return this.projectValue;
  }

  get user(): ContextUser {
    if (!this.userValue) {
      throw new Error("User is not available in context");
    }
    return this.userValue;
  }

  get hasUser(): boolean {
    return this.userValue !== undefined;
  }
}
