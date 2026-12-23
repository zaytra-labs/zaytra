import { GraphQLError } from "graphql";
import type { AdminContextClaims, ContextProject, ContextUser } from "@zaytra/request-context";
import type { ServiceBroker } from "@zaytra/service-runtime";
import type { AdminExtensionCatalogEntry } from "../admin-extensions/AdminExtensionCatalog.js";
import type { AppInstallationStore } from "../control-plane/AppInstallationStore.js";
import type { AppInstallationSecretStore } from "../control-plane/AppInstallationSecretStore.js";
import type { Repository } from "../repositories/Repository.js";
import type { AppRuntimeRegistry } from "../runtime/AppRuntimeRegistry.js";
import type { Loader } from "../loaders/Loader.js";

export interface ServiceContextOptions {
  requestId: string;
  requestTimestamp: number;
  broker: ServiceBroker;
  repository: Repository;
  installations: AppInstallationStore;
  secrets: AppInstallationSecretStore;
  runtimes: AppRuntimeRegistry;
  loaders: Loader;
  /** Only for the GraphQL API; workflows do not need the catalog. */
  adminExtensions?: readonly AdminExtensionCatalogEntry[];
  project?: ContextProject;
  user?: ContextUser;
  adminContext?: AdminContextClaims;
}

/**
 * Request-scoped context for the Apps admin control plane.
 */
export class ServiceContext {
  readonly requestId: string;
  readonly requestTimestamp: number;
  readonly broker: ServiceBroker;
  readonly repository: Repository;
  readonly installations: AppInstallationStore;
  /** Write-only ingress of platform secrets; values never enter workflow input. */
  readonly secrets: AppInstallationSecretStore;
  readonly runtimes: AppRuntimeRegistry;
  readonly loaders: Loader;
  /** The process catalog of admin extensions; the `adminExtensions` query filters it. */
  readonly adminExtensions: readonly AdminExtensionCatalogEntry[];
  readonly adminContext?: AdminContextClaims;

  private readonly currentProject?: ContextProject;
  private readonly currentUser?: ContextUser;

  constructor(options: ServiceContextOptions) {
    this.requestId = options.requestId;
    this.requestTimestamp = options.requestTimestamp;
    this.broker = options.broker;
    this.repository = options.repository;
    this.installations = options.installations;
    this.secrets = options.secrets;
    this.runtimes = options.runtimes;
    this.loaders = options.loaders;
    this.adminExtensions = options.adminExtensions ?? [];
    this.adminContext = options.adminContext;
    this.currentProject = options.project;
    this.currentUser = options.user;
  }

  get project(): ContextProject {
    if (!this.currentProject) {
      throw new GraphQLError("Select a project to use Apps", { extensions: { code: "FORBIDDEN" } });
    }
    return this.currentProject;
  }

  get user(): ContextUser {
    if (!this.currentUser) {
      throw new Error("User not available in context");
    }
    return this.currentUser;
  }

  get hasProject(): boolean {
    return Boolean(this.currentProject);
  }

  get hasUser(): boolean {
    return Boolean(this.currentUser);
  }
}
