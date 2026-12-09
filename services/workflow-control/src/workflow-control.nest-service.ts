import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import {
  getConfig,
  getServiceConfig,
  serviceHasRole,
  resolveWorkflowControlConfig,
  workflowApplicationName,
} from "@zaytra/service-config";
import type { FastifyInstance } from "fastify";
import { InjectBroker, ServiceBroker } from "@zaytra/service-runtime";
import { ConductorControlPlane, startConductorWebSocketServer } from "./api/websocket/index.js";
import { startServer as startGraphqlServer } from "./api/graphql-admin/server.js";
import { registerControlApi } from "./api/http/controlApi.js";
import { Repository } from "./repositories/index.js";
import { DEFAULT_HISTORY_RETENTION_SECONDS } from "./control/historyRetention.js";

interface WorkflowControlServiceConfig {
  readonly ports?: { readonly conductor?: number; readonly admin_graphql?: number };
  readonly control_plane?: {
    readonly database_ref?: string;
    readonly request_timeout_ms?: number;
    readonly executor_timeout_seconds?: number;
    readonly retention_seconds?: number;
    readonly retention_batch_size?: number;
    /** Node heartbeat period, ms; 5000 by default. */
    readonly tick_interval_ms?: number;
    /**
     * Expiry pass period, ms; 60000 by default: executor timeout transitions, cleanup of
     * expired entries, recovery of dead ones and running the policy.
     */
    readonly expire_interval_ms?: number;
    /** Counting pending, alert and the recommended number of executors; disabled by default. */
    readonly policy_observation?: boolean;
  };
}

@Injectable()
export class WorkflowControlNestService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkflowControlNestService.name);
  private conductorServer: FastifyInstance | null = null;
  private graphqlServer: FastifyInstance | null = null;
  private controlPlane: ConductorControlPlane | null = null;

  constructor(
    @Inject(Repository) private readonly repository: Repository,
    @InjectBroker("workflow-control") private readonly broker: ServiceBroker,
  ) {}

  async onModuleInit(): Promise<void> {
    const config = getConfig();
    const { service, global } = getServiceConfig("workflow-control");
    const settings = service as WorkflowControlServiceConfig;
    if (serviceHasRole("workflow-control", "api")) {
      const { conductorKey, operatorApiKey } = resolveWorkflowControlConfig(config);
      if (!config.workflows) throw new Error("Workflow configuration is required by control plane");
      this.controlPlane = new ConductorControlPlane(this.repository, {
        appNames: Object.entries(config.runtimes)
          .filter(
            ([, runtime]) => runtime.roles.includes("api") || runtime.roles.includes("worker"),
          )
          .map(([name]) => workflowApplicationName(config, name)),
        conductorKey,
        environment: global.environment,
        databaseRef: settings.control_plane?.database_ref ?? "workflows",
        systemSchema: config.workflows.schema ?? "dbos",
        requestTimeoutMs: settings.control_plane?.request_timeout_ms,
        executorTimeoutSeconds: settings.control_plane?.executor_timeout_seconds,
        retentionSeconds:
          settings.control_plane?.retention_seconds ?? DEFAULT_HISTORY_RETENTION_SECONDS,
        retentionBatchSize: settings.control_plane?.retention_batch_size ?? 500,
        tickIntervalMs: settings.control_plane?.tick_interval_ms,
        expireIntervalMs: settings.control_plane?.expire_interval_ms,
        policyObservation: settings.control_plane?.policy_observation === true,
        logger: this.logger,
      });
      await this.controlPlane.initialize();
      const plane = this.controlPlane;
      this.conductorServer = await startConductorWebSocketServer({
        port: settings.ports!.conductor!,
        handlers: this.controlPlane.gateway,
        logLevel: global.log_level,
        ready: () => plane.ready,
        configure: (app) => registerControlApi(app, this.repository, plane, operatorApiKey),
      });
      this.logger.log("DBOS Conductor WebSocket API started");
    }
    if (serviceHasRole("workflow-control", "api")) {
      this.graphqlServer = await startGraphqlServer({
        port: settings.ports?.admin_graphql ?? 0,
        broker: this.broker,
        repository: this.repository,
        router: this.controlPlane?.router ?? null,
      });
      this.logger.log("Workflow control Admin GraphQL API started");
    }
    this.logger.log("Workflow control service started");
  }

  async onModuleDestroy(): Promise<void> {
    await this.controlPlane?.close();
    await this.graphqlServer?.close();
    await this.conductorServer?.close();
    await Promise.all([this.repository.client.end(), this.repository.listenerClient.end()]);
    this.graphqlServer = null;
    this.conductorServer = null;
    this.controlPlane = null;
    this.logger.log("Workflow control service stopped");
  }
}
