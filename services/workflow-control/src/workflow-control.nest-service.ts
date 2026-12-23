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
import { ConductorControlPlane, startConductorWebSocketServer } from "./api/websocket/index.js";
import { Repository } from "./repositories/index.js";

interface WorkflowControlServiceConfig {
  readonly ports?: { readonly conductor?: number };
  readonly control_plane?: {
    readonly database_ref?: string;
    readonly request_timeout_ms?: number;
    readonly executor_timeout_seconds?: number;
    /** Node heartbeat period, ms; 5000 by default. */
    readonly tick_interval_ms?: number;
    /**
     * Expiry pass period, ms; 60000 by default: executor timeout transitions, cleanup of
     * expired entries, recovery of dead ones.
     */
    readonly expire_interval_ms?: number;
  };
}

@Injectable()
export class WorkflowControlNestService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkflowControlNestService.name);
  private conductorServer: FastifyInstance | null = null;
  private controlPlane: ConductorControlPlane | null = null;

  constructor(@Inject(Repository) private readonly repository: Repository) {}

  async onModuleInit(): Promise<void> {
    const config = getConfig();
    const { service, global } = getServiceConfig("workflow-control");
    const settings = service as WorkflowControlServiceConfig;
    if (serviceHasRole("workflow-control", "api")) {
      const { conductorKey } = resolveWorkflowControlConfig(config);
      if (!config.workflows) {
        throw new Error("Workflow configuration is required by control plane");
      }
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
        tickIntervalMs: settings.control_plane?.tick_interval_ms,
        expireIntervalMs: settings.control_plane?.expire_interval_ms,
        logger: this.logger,
      });
      await this.controlPlane.initialize();
      const plane = this.controlPlane;
      this.conductorServer = await startConductorWebSocketServer({
        port: settings.ports!.conductor!,
        handlers: this.controlPlane.gateway,
        logLevel: global.log_level,
        ready: () => plane.ready,
      });
      this.logger.log("DBOS Conductor WebSocket API started");
    }
    this.logger.log("Workflow control service started");
  }

  async onModuleDestroy(): Promise<void> {
    await this.controlPlane?.close();
    await this.conductorServer?.close();
    await Promise.all([this.repository.client.end(), this.repository.listenerClient.end()]);
    this.conductorServer = null;
    this.controlPlane = null;
    this.logger.log("Workflow control service stopped");
  }
}
