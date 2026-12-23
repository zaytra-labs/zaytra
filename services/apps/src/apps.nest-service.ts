import { AppsHttpIngress } from "./http-ingress/AppsHttpIngress.js";
import { serviceHasRole } from "@zaytra/service-config";
import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { AppsGraphQLIngress } from "@zaytra/app-graphql-runtime";
import { runtimeServerExtensions, InjectBroker, type ServiceBroker } from "@zaytra/service-runtime";
import { getServiceConfig } from "@zaytra/service-config";
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { startServer } from "./api/graphql-admin/server.js";
import { loadAdminExtensionCatalog } from "./admin-extensions/loadAdminExtensionCatalog.js";
import { AppInstallationStore } from "./control-plane/AppInstallationStore.js";
import { AppInstallationSecretStore } from "./control-plane/AppInstallationSecretStore.js";
import { Repository } from "./repositories/Repository.js";
import { AppRuntimeRegistry } from "./runtime/AppRuntimeRegistry.js";
import { AppsRuntimeHost } from "./runtime/AppsRuntimeHost.js";

interface AppsServiceConfig {
  readonly ports?: {
    readonly admin_graphql?: number;
    readonly app_admin_graphql?: number;
  };
}

@Injectable()
export class AppsNestService implements OnModuleInit, OnModuleDestroy {
  private graphqlServer: FastifyInstance | null = null;

  constructor(
    @InjectBroker("apps") private readonly broker: ServiceBroker,
    @Inject(Repository)
    private readonly repository: Repository,
    @Inject(AppInstallationStore)
    private readonly installations: AppInstallationStore,
    @Inject(AppInstallationSecretStore)
    private readonly secrets: AppInstallationSecretStore,
    @Inject(AppRuntimeRegistry)
    private readonly runtimes: AppRuntimeRegistry,
    @Inject(AppsRuntimeHost)
    private readonly runtimeHost: AppsRuntimeHost,
    @Inject(AppsHttpIngress) private readonly httpIngress: AppsHttpIngress,
    @Inject(AppsGraphQLIngress)
    private readonly graphqlIngress: AppsGraphQLIngress,
  ) {}

  async onModuleInit() {
    await this.repository.db.execute(sql`SELECT 1`);
    await this.runtimeHost.start();
    const service = getServiceConfig("apps").service as AppsServiceConfig;
    if (serviceHasRole("apps", "api")) {
      await this.httpIngress.start();
      this.graphqlServer = await startServer({
        port: service.ports?.admin_graphql ?? 0,
        broker: this.broker,
        repository: this.repository,
        installations: this.installations,
        secrets: this.secrets,
        runtimes: this.runtimes,
        adminExtensions: await loadAdminExtensionCatalog(),
        isReady: () => this.runtimeHost.isReady(),
      });
    }
    if (serviceHasRole("apps", "api")) {
      await this.graphqlIngress.start({ admin: service.ports?.app_admin_graphql }, (surface) =>
        runtimeServerExtensions({ service: "apps", surface }),
      );
    }
  }

  async onModuleDestroy() {
    await this.httpIngress.stop();
    if (this.graphqlServer) {
      await this.graphqlServer.close();
      this.graphqlServer = null;
    }
    await this.graphqlIngress.stop();
  }
}
