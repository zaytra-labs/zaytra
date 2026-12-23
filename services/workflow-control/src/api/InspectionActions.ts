import { Inject, Injectable } from "@nestjs/common";
import { getConfig, getServiceConfig, workflowApplicationName } from "@zaytra/service-config";
import {
  Action,
  BrokerActions,
  InjectBroker,
  KernelError,
  ServiceBroker,
  type BrokerCallContext,
} from "@zaytra/service-runtime";
import type { OperatorContext } from "@zaytra/request-context";
import { Repository } from "../repositories/index.js";
import { InspectionRepository, runFilter } from "../repositories/InspectionRepository.js";
import { inspectPayload } from "../control/inspection.js";
import { dependencyHealth } from "../control/health.js";

interface Request {
  operator: OperatorContext;
  args?: unknown;
}

function topology() {
  const config = getConfig();
  return Object.entries(config.runtimes).map(([name, runtime]) => ({
    name,
    roles: runtime.roles,
    services: runtime.services,
    workerGroups: runtime.worker_groups ?? [],
    application:
      runtime.roles.includes("api") || runtime.roles.includes("worker")
        ? workflowApplicationName(config, name)
        : null,
  }));
}

/** Dedicated broker reads. This surface has no Conductor connection and
 * never looks up a handle in the workflow registry. */
@Injectable()
export class InspectionActions extends BrokerActions {
  constructor(
    @InjectBroker("workflow-control") broker: ServiceBroker,
    @Inject(Repository) private readonly repository: Repository,
  ) {
    super(broker);
  }

  private inspection() {
    const config = getConfig();
    if (!config.workflows?.instance_id) {
      throw Error("Missing execution deployment");
    }
    const { service, global } = getServiceConfig("workflow-control");
    const control = service as { control_plane?: { database_ref?: string } };
    return new InspectionRepository(this.repository.txManager.getConnection(), {
      instance: config.workflows.instance_id,
      schema: config.workflows.schema ?? "dbos",
      databaseRef: control.control_plane?.database_ref ?? "workflows",
      environment: global.environment,
      applications: topology().flatMap((runtime) =>
        runtime.application ? [runtime.application] : [],
      ),
    });
  }

  private async authorize(
    operator: OperatorContext,
    ctx: BrokerCallContext,
    capability = "health:read",
  ) {
    if (
      ctx.caller.kind !== "action" ||
      ctx.caller.service !== "operations" ||
      ctx.app ||
      ctx.eventHandler ||
      ctx.adminContext ||
      operator?.service !== "operations" ||
      operator.kind !== "operator" ||
      operator.target ||
      operator.mode !== "OPERATOR" ||
      operator.aud !== "urn:zaytra:ops" ||
      operator.instanceId !== getConfig().workflows?.instance_id ||
      !(operator.expiresAt > Date.now()) ||
      !operator.capabilities.includes(capability) ||
      !(await this.broker.call<boolean>("iam.checkOperationsOperator", { operator, capability }))
    ) {
      throw new KernelError("OPERATOR_ACCESS_DENIED", "OPERATOR_ACCESS_DENIED");
    }
  }

  @Action("topology", { readOnly: true })
  async topology({ operator }: Request, ctx: BrokerCallContext) {
    await this.authorize(operator, ctx);
    return topology();
  }

  @Action("executors", { readOnly: true })
  async executors({ operator }: Request, ctx: BrokerCallContext) {
    await this.authorize(operator, ctx);
    // An application belongs to one runtime. The executor ID names the runtime only where the
    // deployment puts it there, so it does not identify the runtime of a local process.
    const runtimes = new Map(topology().map(({ application, name }) => [application, name]));
    return (await this.inspection().executors()).map((executor) => ({
      ...executor,
      runtime: runtimes.get(executor.application) ?? executor.runtime,
    }));
  }

  @Action("dependencyHealth", { readOnly: true })
  async dependencyHealth({ operator }: Request, ctx: BrokerCallContext) {
    await this.authorize(operator, ctx);
    return dependencyHealth(this.repository.txManager.getConnection(), this.broker);
  }

  @Action("runs", { readOnly: true })
  async runs({ operator, args }: Request, ctx: BrokerCallContext) {
    await this.authorize(operator, ctx);
    return this.inspection().runs(runFilter.parse(args));
  }

  // This read has one synchronous side effect, its mandatory disclosure audit.
  @Action("auditedPayload")
  async auditedPayload({ operator, args }: Request, ctx: BrokerCallContext) {
    return inspectPayload(this.broker, this.inspection(), operator, args, () =>
      this.authorize(operator, ctx, "workflows:disclose"),
    );
  }
}
