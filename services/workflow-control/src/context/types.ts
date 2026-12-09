import type { AdminContextClaims, ContextProject, ContextUser } from "@zaytra/request-context";
import type { ServiceBroker } from "@zaytra/service-runtime";
import type { CommandRouter } from "../control/commandRouter.js";
import type { Loader } from "../loaders/Loader.js";
import type { Repository } from "../repositories/Repository.js";

export interface ServiceContextOptions {
  requestId: string;
  broker: ServiceBroker;
  repository: Repository;
  router: CommandRouter | null;
  loaders: Loader;
  project?: ContextProject;
  user?: ContextUser;
  adminContext?: AdminContextClaims;
}

export class ServiceContext {
  readonly requestId: string;
  readonly broker: ServiceBroker;
  readonly repository: Repository;
  readonly router: CommandRouter | null;
  readonly loaders: Loader;
  readonly adminContext?: AdminContextClaims;
  private readonly projectValue?: ContextProject;
  private readonly userValue?: ContextUser;

  constructor(options: ServiceContextOptions) {
    this.requestId = options.requestId;
    this.broker = options.broker;
    this.repository = options.repository;
    this.router = options.router;
    this.loaders = options.loaders;
    this.adminContext = options.adminContext;
    this.projectValue = options.project;
    this.userValue = options.user;
  }

  get project(): ContextProject {
    if (!this.projectValue) throw new Error("Project is not available in workflow-control context");
    return this.projectValue;
  }

  get user(): ContextUser {
    if (!this.userValue) throw new Error("User is not available in workflow-control context");
    return this.userValue;
  }

  get hasUser(): boolean {
    return this.userValue !== undefined;
  }
}
