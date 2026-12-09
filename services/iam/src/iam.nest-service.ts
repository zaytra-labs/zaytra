import { serviceHasRole } from "@zaytra/service-config";
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import type { FastifyInstance } from "fastify";
import { Kernel } from "./kernel/Kernel.js";
import { getServiceConfig } from "@zaytra/service-config";
import { startIamHttpServer } from "./api/http/server.js";
import { resolveIamHttpRuntimeConfiguration } from "./api/http/iamHttpConfiguration.js";

const { service, global } = getServiceConfig("iam");

@Injectable()
export class IamNestService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IamNestService.name);
  private httpServer: FastifyInstance | null = null;

  constructor(@Inject(Kernel) private readonly kernel: Kernel) {}

  async onModuleInit() {
    this.logger.debug("IAM onModuleInit started");

    const http = resolveIamHttpRuntimeConfiguration({ service, global });
    if (http.deprecatedAdminGraphqlPortAliasUsed) {
      this.logger.warn(
        "IAM ports.admin_graphql is deprecated; use ports.iam_http for the shared listener",
      );
    }
    if (serviceHasRole("iam", "api")) {
      this.httpServer = await startIamHttpServer({
        kernel: this.kernel,
        global,
        http,
      });
    }
    this.logger.debug("IAM HTTP server started");
  }

  async onModuleDestroy() {
    if (this.httpServer) {
      await this.httpServer.close();
    }

    if (this.kernel) {
      await this.kernel.close();
    }

    this.logger.log("IAM service stopped");
  }
}
