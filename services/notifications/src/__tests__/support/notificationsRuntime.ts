import { randomUUID } from "node:crypto";
import { Logger } from "@nestjs/common";
import {
  ActionRegistry,
  DBOS,
  ServiceBroker,
  WorkflowModule,
  WorkflowRegistry,
  type BrokerCallContext,
} from "@zaytra/service-runtime";
import {
  getConfig,
  resolveRuntimeQueues,
  setServiceDeclarations,
  type NotificationDefinitionDeclaration,
  type ServiceDeclaration,
} from "@zaytra/service-config";
import type { Apps, IAM, Notifications } from "@zaytra/broker-contracts";
import { isolatedPostgres } from "../../../../../scripts/testing/postgres.js";
import { NotificationBrokerActions } from "../../actions/index.js";
import { runWithContext, ServiceContext } from "../../context/index.js";
import { NotificationIngressService } from "../../handlers/NotificationIngressService.js";
import { Kernel } from "../../kernel/Kernel.js";
import { Loader } from "../../loaders/Loader.js";
import { runtimeDeclaration } from "../../runtime-declaration.js";
import { NotificationDeliveryWorkflow } from "../../workflows/NotificationDeliveryWorkflow.js";
import {
  NotificationAuthEnqueueWorkflow,
  NotificationEnqueueWorkflow,
} from "../../workflows/NotificationEnqueueWorkflow.js";
import { NotificationIngestEventWorkflow } from "../../workflows/NotificationIngestEventWorkflow.js";
import { NotificationProviderDeliveryWorkflow } from "../../workflows/NotificationProviderDeliveryWorkflow.js";
import { NotificationRetentionGlobalWorkflow } from "../../workflows/NotificationRetentionWorkflow.js";

const APPLICATION = "notifications-test";

export interface TestProject {
  readonly id: string;
  readonly organizationId: string;
  readonly displayName: string;
  readonly slug: string;
  active: boolean;
}

/** The occurrence and the delivery of one stored notification. */
export interface DeliveryRow {
  readonly id: string;
  readonly definition_key: string;
  readonly status: string;
  readonly rendered_content: string | null;
  readonly pii_purged_at: Date | null;
}

export async function until<T>(
  read: () => Promise<T> | T,
  matches: (value: T) => boolean,
  timeoutMs = 20_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (matches(value)) {
      return value;
    }
    if (Date.now() > deadline) {
      throw new Error(`Condition was not reached, last value: ${JSON.stringify(value)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/** IAM also reads the purpose of a lookup that Notifications makes. */
type ProjectLookup = IAM.GetProjectByIdParams & {
  notificationPurpose?: "realmSender" | "continuation";
};

/**
 * The Notifications runtime over a PostgreSQL database of its own: the declared workflows and
 * queues on DBOS, the broker, the kernel and the repository. Only the answers of IAM and of the
 * providers behind Apps belong to the test.
 */
export async function startNotificationsRuntime(
  definitions: Readonly<Record<string, readonly NotificationDefinitionDeclaration<string>[]>>,
) {
  Logger.overrideLogger(false);
  const db = await isolatedPostgres("notifications");
  const databaseUrl = db.pool.options.connectionString!;
  const producers = Object.entries({ iam: [], apps: [], ...definitions }).map(
    ([service, notificationDefinitions]): ServiceDeclaration<string> => ({
      service,
      roles: ["api"],
      groups: [],
      queues: [],
      workflows: [],
      contributions: { notificationDefinitions },
    }),
  );
  const declarations = [runtimeDeclaration, ...producers];
  setServiceDeclarations(declarations);

  const { workflows } = runtimeDeclaration;
  const { queues, listenQueues } = resolveRuntimeQueues(declarations, {
    services: ["notifications"],
    roles: ["worker"],
    worker_groups: [...runtimeDeclaration.groups],
  } as never);
  const config: ConstructorParameters<typeof WorkflowRegistry>[0] = {
    declarations,
    workflowApplications: Object.fromEntries(workflows.map(({ name }) => [name, APPLICATION])),
    workflowQueueApplications: Object.fromEntries(
      workflows.flatMap(({ name, queue }) => (queue ? [[name, { [queue]: APPLICATION }]] : [])),
    ),
    apiServices: declarations.map(({ service }) => service),
    listenQueues,
    instanceId: getConfig().workflows!.instance_id,
    executionVersion: "test",
    executorId: APPLICATION,
    admissionSecret: randomUUID() + randomUUID(),
    worker: true,
    drainTimeoutMs: 0,
    dbosDatabaseUrl: databaseUrl,
    systemDatabasePoolSize: 24,
    systemDatabasePollingConcurrency: 8,
    maxConcurrentQueueDispatches: 8,
    clientDatabasePoolSize: 8,
    clientDatabasePollingConcurrency: 4,
    advisoryLockPoolSize: 2,
    name: APPLICATION,
    schema: "dbos",
    queues: queues.map(
      ({ group: _group, partitionKeyStrategy: _key, applicationStrategy: _app, ...queue }) => ({
        ...queue,
        applicationName: APPLICATION,
        minPollingIntervalMs: 50,
      }),
    ),
  };
  const { module } = WorkflowModule.forRoot(config);
  const registry = new WorkflowRegistry(config);
  const workflowModule = new (module as typeof WorkflowModule)(config, registry);

  const actions = new ActionRegistry();
  const broker = (serviceName: string) => new ServiceBroker(actions, { serviceName }, registry);
  const notifications = broker("notifications");
  const iam = broker("iam");
  const apps = broker("apps");

  const projects = new Map<string, TestProject>();
  const lookups: ProjectLookup[] = [];
  const finished: Record<string, unknown>[] = [];
  const sent: Notifications.NotificationDeliveryInput[] = [];
  const state = {
    /** Runs before IAM answers a project lookup. */
    lookup: async (_params: ProjectLookup): Promise<void> => {},
    /** The provider behind the only installation. */
    provider: async (
      _input: Notifications.NotificationDeliveryInput,
    ): Promise<Notifications.NotificationDeliveryReceipt> => ({ state: "ACCEPTED" }) as never,
  };
  iam.register("verifyWorkflowScope", async () => ({ status: "allowed" }));
  iam.register("getProjectById", async (params?: ProjectLookup) => {
    if (!params) {
      throw new Error("Missing project lookup");
    }
    lookups.push(params);
    await state.lookup(params);
    const project = projects.get(params.id);
    const visible =
      project?.organizationId === params.organizationId && (project?.active || !params.activeOnly);
    return { project: visible ? project : null };
  });
  iam.register("bindAuthDelivery", async () => ({ accepted: true }));
  iam.register("finishAuthDelivery", async (params?: Record<string, unknown>) => {
    finished.push(params ?? {});
    return {};
  });
  const route = { appCode: "mailer", installationId: randomUUID() };
  apps.register("listCapabilityRoutes", async () => ({ routes: [route] }));
  apps.register("executeCapability", async (params?: Apps.ExecuteCapabilityParams) => {
    if (!params) {
      throw new Error("Missing capability call");
    }
    if (params.operation === "getCapabilities") {
      return { ...route, data: { channels: ["EMAIL", "SMS"] } };
    }
    const input = params.input as Notifications.NotificationDeliveryInput;
    sent.push(input);
    return { ...route, data: await state.provider(input) };
  });

  const kernel = Kernel.create(notifications, registry, db.pool as never, randomUUID());
  new NotificationBrokerActions(notifications).onModuleInit();
  for (const instance of [
    new NotificationEnqueueWorkflow(notifications),
    new NotificationAuthEnqueueWorkflow(notifications),
    new NotificationIngestEventWorkflow(notifications),
    new NotificationDeliveryWorkflow(notifications),
    new NotificationProviderDeliveryWorkflow(notifications),
    new NotificationRetentionGlobalWorkflow(notifications),
  ]) {
    instance.onModuleInit();
  }
  await workflowModule.onApplicationBootstrap();
  const ingress = new NotificationIngressService(notifications);

  return {
    db,
    kernel,
    notifications,
    producer: broker,
    lookups,
    finished,
    sent,
    state,

    /** The stored result of a finished workflow; rejects with its stored error. */
    result: <T>(workflowId: string): Promise<T> =>
      DBOS.retrieveWorkflow<T>(workflowId).getResult() as Promise<T>,

    /** The process stops and starts again; whatever still hangs in the old one stays dead. */
    async restart(change?: () => Promise<unknown>): Promise<void> {
      await DBOS.shutdown();
      await change?.();
      await DBOS.launch();
    },

    project(values: Partial<TestProject> = {}): TestProject {
      const id = randomUUID();
      const project: TestProject = {
        id,
        organizationId: randomUUID(),
        displayName: "Northwind",
        slug: `project-${id}`,
        active: true,
        ...values,
      };
      projects.set(id, project);
      return project;
    },

    /** Delivers a published event the way Events calls the handler of Notifications. */
    async ingest(
      project: Pick<TestProject, "id" | "organizationId">,
      eventType: string,
      notification: Record<string, unknown>,
    ): Promise<string> {
      const eventId = randomUUID();
      const response = await ingress.enqueue(
        {
          event: {
            eventId,
            eventType,
            source: "orders",
            subject: { type: "Order", id: randomUUID() },
            timestamp: new Date().toISOString(),
            context: { organizationId: project.organizationId, correlationId: randomUUID() },
            payload: { notification: { projectId: project.id, ...notification } },
          } as never,
          delivery: { idempotencyKey: eventId } as never,
        },
        { caller: { kind: "event", service: "events" } } as unknown as BrokerCallContext,
      );
      if (!response.success) {
        throw new Error(response.error?.message);
      }
      return response.data!.workflowId;
    },

    inProject<T>(project: TestProject, work: () => Promise<T>): Promise<T> {
      const context = new ServiceContext({
        requestId: randomUUID(),
        kernel,
        loaders: new Loader(kernel.repository, kernel.renderer),
        project: { ...project, name: project.slug },
      });
      return runWithContext(context, work);
    },

    async deliveries(projectId: string): Promise<DeliveryRow[]> {
      const { rows } = await db.pool.query<DeliveryRow>(
        `SELECT d.id, o.definition_key, d.status, d.rendered_content, o.pii_purged_at
         FROM notifications.notification_deliveries d
         JOIN notifications.notification_occurrences o ON o.id = d.occurrence_id
         WHERE d.project_id = $1 ORDER BY d.id`,
        [projectId],
      );
      return rows;
    },

    async occurrences(projectId: string): Promise<number> {
      const { rows } = await db.pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM notifications.notification_occurrences
         WHERE project_id = $1`,
        [projectId],
      );
      return rows[0]!.count;
    },

    async close(): Promise<void> {
      await DBOS.shutdown();
      await registry.onModuleDestroy();
      await kernel.close();
      await db.close();
    },
  };
}

export type NotificationsRuntime = Awaited<ReturnType<typeof startNotificationsRuntime>>;
