import { getServiceConfig, serviceHasRole } from "@zaytra/service-config";
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnApplicationBootstrap,
} from "@nestjs/common";
import type { FastifyInstance } from "fastify";
import { recoverPublications, schedulePurges } from "./services/lifecycle/schedule.js";
import { Kernel } from "./kernel/Kernel.js";
import { startIamHttpServer } from "./api/http/server.js";
import { resolveIamHttpRuntimeConfiguration } from "./api/http/iamHttpConfiguration.js";

const { service, global } = getServiceConfig("iam");

@Injectable()
export class IamNestService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(IamNestService.name);
  private dispatchTimer?: NodeJS.Timeout;
  private dispatching = false;
  private purging = false;
  private recovering = false;
  private purgeTimer?: NodeJS.Timeout;
  private cleanupTimer?: NodeJS.Timeout;
  private httpServer: FastifyInstance | null = null;

  constructor(@Inject(Kernel) private readonly kernel: Kernel) {}

  async onApplicationBootstrap() {
    // Broker actions register during module initialization, including a co-located Audit.

    const http = resolveIamHttpRuntimeConfiguration({ service, global });
    if (http.deprecatedAdminGraphqlPortAliasUsed) {
      this.logger.warn(
        "IAM ports.admin_graphql is deprecated; use ports.iam_http for the shared listener",
      );
    }
    if (serviceHasRole("iam", "api")) {
      await this.kernel.applicationAuthAudit.assertReady();
      this.httpServer = await startIamHttpServer({
        kernel: this.kernel,
        global,
        http,
      });
      // Each cleanup is idempotent and only handles expired IAM state.
      this.cleanupTimer = setInterval(
        () => {
          void this.kernel.repository.applicationAuthorizationContext.cleanup().catch(() => {
            this.logger.warn("Expired authorization state cleanup failed");
          });
        },
        60 * 60 * 1000,
      );
      this.cleanupTimer.unref();
    }
    if (serviceHasRole("iam", "scheduler")) {
      this.dispatchTimer = setInterval(() => {
        void this.dispatchDeliveries();
      }, 2000);
      this.dispatchTimer.unref();
      this.purgeTimer = setInterval(() => {
        if (!this.recovering) {
          this.recovering = true;
          void recoverPublications(this.kernel)
            .catch((error: unknown) => this.logger.error("Lifecycle recovery failed", error))
            .finally(() => {
              this.recovering = false;
            });
        }
        if (this.purging) {
          return;
        }
        this.purging = true;
        void schedulePurges(this.kernel)
          .catch((error: unknown) => this.logger.error("Tenant purge dispatch failed", error))
          .finally(() => {
            this.purging = false;
          });
      }, 30_000);
      this.purgeTimer.unref();
    }
    this.logger.debug("IAM HTTP server started");
  }

  private async dispatchDeliveries() {
    if (this.dispatching) {
      return;
    }
    this.dispatching = true;
    try {
      await this.kernel.dispatchAuthDeliveries();
    } catch {
      this.logger.error("Authentication or system mail dispatch failed");
    } finally {
      this.dispatching = false;
    }
  }

  async onModuleDestroy() {
    clearInterval(this.dispatchTimer);
    clearInterval(this.purgeTimer);
    clearInterval(this.cleanupTimer);
    if (this.httpServer) {
      await this.httpServer.close();
    }

    if (this.kernel) {
      await this.kernel.close();
    }

    this.logger.log("IAM service stopped");
  }
}
