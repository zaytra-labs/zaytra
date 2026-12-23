import { loadWorkerProviders } from "./worker-providers.js";
import { Module } from "@nestjs/common";
import {
  BrokerModule,
  providerFactory,
  DATABASE_CLIENT,
  DBOS_DATASOURCE,
  getBrokerToken,
  WORKFLOW_REGISTRY,
  type DatabaseClient,
  type DrizzleDataSource,
  type ServiceBroker,
  type WorkflowRegistry,
} from "@zaytra/service-runtime";
import { MediaBrokerActions } from "./actions";
import { MediaNestService } from "./media.nest-service";
import { FileGarbageCollectorScheduler } from "./scheduled/FileGarbageCollectorScheduler";

import { S3Client, S3_CLIENT } from "./infrastructure/S3Client.js";
import { cdnAdapterRegistry } from "./infrastructure/cdn/CdnAdapterRegistry.js";
import { createHmacSigningAdapter } from "./infrastructure/cdn/adapters/hmacSigningAdapter.js";
import { composedOptionsTransformAdapter } from "./infrastructure/cdn/adapters/composedOptionsTransformAdapter.js";
import { bunnyTransformAdapter } from "./infrastructure/cdn/adapters/bunnyTransformAdapter.js";
import { EnvSecretProvider } from "./infrastructure/secrets/EnvSecretProvider.js";
import { Kernel } from "./kernel/Kernel.js";

cdnAdapterRegistry.registerSigning("hmac-v1", createHmacSigningAdapter(new EnvSecretProvider()));
cdnAdapterRegistry.registerTransform("composed-options-v1", composedOptionsTransformAdapter);
cdnAdapterRegistry.registerTransform("bunny-v1", bunnyTransformAdapter);

@Module({
  imports: [BrokerModule.forFeature({ serviceName: "media" })],
  providers: [
    ...(await loadWorkerProviders()),
    MediaBrokerActions,
    {
      provide: Kernel,
      inject: [
        getBrokerToken("media"),
        WORKFLOW_REGISTRY,
        DATABASE_CLIENT,
        DBOS_DATASOURCE,
        S3_CLIENT,
      ],
      useFactory: (
        broker: ServiceBroker,
        workflow: WorkflowRegistry,
        dbClient: DatabaseClient,
        dataSource: DrizzleDataSource,
        storage: S3Client,
      ) => Kernel.create(broker, workflow, dbClient, dataSource, storage),
    },
    MediaNestService,
    FileGarbageCollectorScheduler,

    providerFactory({
      provide: S3_CLIENT,
      create: () => new S3Client(),
      descriptor: { service: "media", dependency: "object-storage" },
      operations: ["deleteObject", "putObject", "getObject", "sign", "preparePrivate"],
    }),
  ],
})
export class MediaModule {}
