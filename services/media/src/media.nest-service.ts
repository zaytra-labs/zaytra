import { getBucketName } from "./infrastructure/s3/index.js";
import { serviceHasRole } from "@zaytra/service-config";
import { Inject, Injectable, Logger, OnModuleInit, OnModuleDestroy } from "@nestjs/common";
import { buildS3Config, getServiceConfig } from "@zaytra/service-config";
import type { FastifyInstance } from "fastify";
import { startServer } from "./api/graphql-admin/server";
import { Kernel } from "./kernel/Kernel";

const { service } = getServiceConfig("media");

@Injectable()
export class MediaNestService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MediaNestService.name);
  private kernel!: Kernel;
  private graphqlServer: FastifyInstance | null = null;
  private privateBucketRetry: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(@Inject(Kernel) private readonly initializedKernel: Kernel) {}

  async onModuleInit() {
    this.logger.debug("Media onModuleInit started");

    this.kernel = this.initializedKernel;
    this.logger.debug("Kernel created");

    if (service.s3) {
      const { region, endpoint } = buildS3Config(service.s3);
      for (const name of [getBucketName(), `${getBucketName()}-private`]) {
        await this.kernel.repository.bucket.ensureSystem(name, region ?? "us-east-1", endpoint);
      }
      await this.preparePrivateBucket();
    }

    if (serviceHasRole("media", "api")) {
      this.graphqlServer = await startServer({
        port: service.ports?.admin_graphql ?? 0,
      });
    }
    this.logger.debug("GraphQL server started");

    this.logger.log("Media service started");
  }

  /** Storage may be unreachable at startup. Private uploads fail until this succeeds. */
  private async preparePrivateBucket(delay = 5000): Promise<void> {
    try {
      await this.kernel.storage.preparePrivate();
    } catch (error) {
      if (this.stopped) {
        return;
      }
      this.logger.error(
        { error: error instanceof Error ? error.message : String(error) },
        "Private media bucket is not ready, retrying",
      );
      this.privateBucketRetry = setTimeout(
        () => void this.preparePrivateBucket(Math.min(delay * 2, 60000)),
        delay,
      );
      this.privateBucketRetry.unref();
    }
  }

  async onModuleDestroy() {
    this.stopped = true;
    if (this.privateBucketRetry) {
      clearTimeout(this.privateBucketRetry);
    }
    if (this.graphqlServer) {
      await this.graphqlServer.close();
    }

    if (this.kernel) {
      await this.kernel.close();
    }

    this.logger.log("Media service stopped");
  }
}
