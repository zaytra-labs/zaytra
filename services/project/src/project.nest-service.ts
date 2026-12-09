import { serviceHasRole } from "@zaytra/service-config";
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { getServiceConfig } from "@zaytra/service-config";
import type { FastifyInstance } from "fastify";
import { Kernel } from "./kernel/Kernel.js";
import { startServer } from "./api/graphql-admin/server.js";

const { service } = getServiceConfig("project");

@Injectable()
export class ProjectNestService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ProjectNestService.name);
  private graphqlServer: FastifyInstance | null = null;

  constructor(@Inject(Kernel) private readonly kernel: Kernel) {}

  async onModuleInit() {
    if (serviceHasRole("project", "api")) {
      this.graphqlServer = await startServer({
        port: service.ports?.admin_graphql ?? 0,
      });
    }

    this.logger.log("Project service started");
  }

  async onModuleDestroy() {
    if (this.graphqlServer) {
      await this.graphqlServer.close();
    }

    await this.kernel.close();

    this.logger.log("Project service stopped");
  }
}
