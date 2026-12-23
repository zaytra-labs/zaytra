import { serviceHasRole } from "@zaytra/service-config";
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import type { FastifyInstance } from "fastify";
import {
  DATABASE_CLIENT,
  InjectBroker,
  ServiceBroker,
  WORKFLOW_REGISTRY,
  WorkflowRegistry,
  type DatabaseClient,
} from "@zaytra/service-runtime";
import { getServiceConfig } from "@zaytra/service-config";
import { startServer } from "./api/graphql-admin/server.js";
import { Kernel } from "./kernel/Kernel.js";
import { auditFailureCode } from "./infrastructure/auditFailureCode.js";
import { IamReconciler } from "./repositories/IamReconciliation.js";

const { service } = getServiceConfig("audit");

@Injectable()
export class AuditNestService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuditNestService.name);
  private reconciliation?: NodeJS.Timeout;
  private kernel!: Kernel;
  private running?: Promise<void>;
  private server: FastifyInstance | null = null;

  constructor(
    @InjectBroker("audit") private readonly broker: ServiceBroker,
    @Inject(WORKFLOW_REGISTRY) private readonly workflow: WorkflowRegistry,
    @Inject(DATABASE_CLIENT) private readonly dbClient: DatabaseClient,
  ) {}

  async onModuleInit(): Promise<void> {
    this.kernel = Kernel.create(this.broker, this.workflow, this.dbClient);
    if (serviceHasRole("audit", "api")) {
      this.server = await startServer({ port: service.ports?.admin_graphql ?? 0 });
    }
    if (serviceHasRole("audit", "scheduler")) {
      const reconciler = new IamReconciler(this.workflow.instanceId);
      // Only the independent retention job can retire confirmed, expired receipts.
      const reconcile = async () => {
        try {
          await reconciler.run(this.kernel.security.pool, (input) =>
            this.broker.call("iam.securityTransactionStatus", input, {
              deadline: Date.now() + 2000,
            }),
          );
        } catch (error) {
          this.logger.error({
            message: "IAM security changes remain unconfirmed",
            code: auditFailureCode(error),
          });
        }
      };
      this.reconciliation = setInterval(() => {
        this.running ??= reconcile().finally(() => {
          this.running = undefined;
        });
      }, 60_000);
      this.reconciliation.unref();
    }
    this.logger.log("Audit service started");
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.reconciliation);
    await this.running;
    if (this.server) {
      await this.server.close();
    }
    if (this.kernel) {
      await this.kernel.close();
    }
    this.logger.log("Audit service stopped");
  }
}
