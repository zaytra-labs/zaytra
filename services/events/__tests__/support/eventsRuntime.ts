import { jest } from "@jest/globals";
import { randomUUID } from "node:crypto";
import { registerInternalQueue } from "@dbos-inc/dbos-sdk/eventreceiver";
import { Logger } from "@nestjs/common";
import {
  ActionRegistry,
  BrokerWorkflows,
  DBOS,
  DrizzleDataSource,
  ServiceBroker,
  Workflow,
  WorkflowModule,
  WorkflowRegistry,
  emitEvent,
  type BrokerCallContext,
  type IdempotencyContext,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { getConfig, setServiceDeclarations, type ServiceDeclaration } from "@zaytra/service-config";
import {
  eventScope,
  type AggregateMutationAudit,
  type DomainEvent,
  type EventEmitResult,
  type EventHandlerDelivery,
} from "@zaytra/event-contracts";
import { isolatedPostgres } from "../../../../scripts/testing/postgres.js";
import { DispatchScheduler } from "../../src/DispatchScheduler.js";
import { EventsBrokerActions } from "../../src/actions/index.js";
import { Kernel } from "../../src/kernel/Kernel.js";
import { runtimeDeclaration } from "../../src/runtime-declaration.js";
import {
  EventDeliveryAttemptWorkflow,
  EventDeliveryWorkflow,
  EventDispatchFollowUpWorkflow,
  EventDispatchPageWorkflow,
  EventDispatchWorkflow,
  EventEmitWorkflow,
  EventSettlePageWorkflow,
} from "../../src/workflows/index.js";

const APPLICATION = "events-test";
const SUBSCRIBERS = ["media", "notifications", "billing", "audit"] as const;
type Subscriber = (typeof SUBSCRIBERS)[number];

/** What a handler receives, for a single and for a batch action alike. */
export interface HandlerCall {
  readonly events: DomainEvent[];
  readonly deliveries: EventHandlerDelivery[];
  readonly batch: boolean;
  readonly context: BrokerCallContext;
}

type WorkflowStepMethod = (...args: never[]) => Promise<unknown>;

interface StartedWorkflow {
  readonly workflowId: string;
  readonly status: "started";
}

interface RetryPolicy {
  readonly maxAttempts: number;
  readonly intervalSeconds: number;
  readonly backoffRate: number;
}

export interface EventRow {
  readonly event_id: string;
  readonly event_type: string;
  readonly event_sequence: number;
  readonly status: string;
  readonly locked_by: string | null;
  readonly dispatch_completed_at: Date | null;
  readonly updated_at: Date;
  readonly timestamp: Date;
  readonly correlation_id: string;
  readonly parent_workflow_id: string | null;
  readonly payload: Record<string, unknown>;
}

export interface WorkflowRow {
  readonly id: string;
  readonly name: string;
  readonly status: string;
}

/** A workflow of a subscriber, started from its event handler. */
class MediaIndexWorkflow extends BrokerWorkflows<{ fileId: string }, string> {
  @Workflow("index")
  async run(input: { fileId: string }): Promise<string> {
    return `indexed ${input.fileId}`;
  }
}

/** What a producer publishes; the scope is the organization of the log. */
export interface Publication {
  readonly eventType: string;
  readonly emitKey: string;
  readonly subject: { readonly type: string; readonly id: string };
  readonly payload?: Record<string, unknown>;
  readonly context?: Record<string, unknown>;
  readonly audit?: AggregateMutationAudit;
}

/** The publication of a producer, exactly as services publish. */
function emit(
  broker: ServiceBroker,
  { context, payload = {}, ...event }: Publication & { readonly organizationId: string },
  idempotency: IdempotencyContext,
  workflowContext: WorkflowExecutionContext | undefined,
): Promise<EventEmitResult> {
  const { organizationId, ...published } = event;
  return emitEvent(
    broker,
    { ...published, payload, context: { organizationId, ...context } } as never,
    idempotency,
    { workflowContext: workflowContext ?? { scope: { kind: "organization", organizationId } } },
  );
}

/** A command of a producer that publishes from its own workflow. */
class MediaPublishWorkflow extends BrokerWorkflows<
  Publication & { readonly organizationId: string },
  EventEmitResult
> {
  @Workflow("publish")
  async run(
    {
      callerService: _caller,
      ...event
    }: Publication & {
      readonly organizationId: string;
      readonly callerService?: string;
    },
    workflowContext?: WorkflowExecutionContext,
  ): Promise<EventEmitResult> {
    return emit(
      this.broker,
      event,
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "publish",
        organizationId: event.organizationId,
      },
      workflowContext,
    );
  }
}

/** A gate that holds the callers of `pass` until it is opened. */
export function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  let waiting = 0;
  return {
    open,
    get waiting() {
      return waiting;
    },
    async pass(): Promise<void> {
      waiting++;
      await opened;
    },
  };
}

const abandoned = new Set<(error: Error) => void>();

/** A process that stopped here: the caller does not continue while the runtime works. */
export const stopped = (): Promise<never> =>
  new Promise((_resolve, reject) => {
    abandoned.add(reject);
  });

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

/**
 * The Events runtime as production assembles it: the declared workflows and queues on DBOS, the
 * workflow registry with its admission proofs, the broker, the scheduler and the repository over a
 * PostgreSQL database of its own. Only IAM answers and event handlers belong to the test.
 */
export async function startEventsRuntime() {
  // Every script and step logs; failures of the tests are reported by their assertions.
  Logger.overrideLogger(false);
  const debug = console.debug;
  console.debug = () => {};
  const db = await isolatedPostgres("events");
  const databaseUrl = db.pool.options.connectionString!;
  const subscriber = (service: string): ServiceDeclaration<string> => ({
    service,
    roles: ["api"],
    groups: [],
    queues: [],
    workflows:
      service === "media"
        ? [
            ["media.index", "MediaIndexWorkflow"] as const,
            ["media.publish", "MediaPublishWorkflow"] as const,
          ].map(([name, className]) => ({
            name,
            className,
            execution: "direct" as const,
            group: "api",
            policies: [],
            serviceAccess: { callers: ["media"], scope: "organization" as const },
          }))
        : [],
  });
  const declarations = [runtimeDeclaration, ...SUBSCRIBERS.map(subscriber), subscriber("iam")];
  setServiceDeclarations(declarations);
  const workflows = declarations.flatMap((declaration) => declaration.workflows);
  const config: ConstructorParameters<typeof WorkflowRegistry>[0] = {
    declarations,
    workflowApplications: Object.fromEntries(workflows.map(({ name }) => [name, APPLICATION])),
    workflowQueueApplications: Object.fromEntries(
      workflows.flatMap(({ name, queue }) => (queue ? [[name, { [queue]: APPLICATION }]] : [])),
    ),
    apiServices: declarations.map(({ service }) => service),
    listenQueues: runtimeDeclaration.queues.map(({ name }) => name),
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
    queues: runtimeDeclaration.queues.map(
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
  const events = broker("events");
  const services = Object.fromEntries(
    SUBSCRIBERS.map((service) => [service, broker(service)]),
  ) as Record<Subscriber, ServiceBroker>;
  broker("iam").register("verifyWorkflowScope", async () => ({ status: "allowed" }));

  const dataSource = new DrizzleDataSource(
    "zaytra-transactions",
    { connectionString: databaseUrl, max: 8 },
    {},
    "dbos",
  );
  const kernel = await Kernel.create(events, registry, db.pool, dataSource as never);
  new EventsBrokerActions(events).onModuleInit();
  const steps = {
    page: new EventDispatchPageWorkflow(events),
    delivery: new EventDeliveryWorkflow(events),
    emit: new EventEmitWorkflow(events),
  };
  const instances = [
    new EventDispatchWorkflow(events),
    ...Object.values(steps),
    new EventDispatchFollowUpWorkflow(events),
    new EventSettlePageWorkflow(events),
    new EventDeliveryAttemptWorkflow(events),
    new MediaIndexWorkflow(services.media),
    new MediaPublishWorkflow(services.media),
  ];
  for (const instance of instances) {
    instance.onModuleInit();
  }
  // After a restart the workflows of the old process are gone. Here they share the process with
  // their recovered copies, so whatever they still wait for must never return to them.
  let process = 0;
  const own =
    <A extends unknown[], R>(wait: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      const started = process;
      const [settled] = await Promise.allSettled([wait.apply(DBOS, args)]);
      if (started !== process) {
        return stopped();
      }
      if (settled.status === "rejected") {
        throw settled.reason;
      }
      return settled.value;
    };
  const getResult = DBOS.getResult.bind(DBOS);
  Object.assign(DBOS, {
    getResult: own((workflowId: string, timeoutSeconds?: number) =>
      getResult(workflowId, { timeoutSeconds, pollingIntervalMs: 50 }),
    ),
    getWorkflowStatus: own(DBOS.getWorkflowStatus),
    sleep: own(DBOS.sleep),
  });
  // The launch keeps a queue that is already registered. Its default interval is a second.
  registerInternalQueue("_dbos_internal_queue", { minPollingIntervalMs: 50 });
  await workflowModule.onApplicationBootstrap();
  const scheduler = new DispatchScheduler(events);
  const subscriptions = new Set<() => void>();

  const rows = async <T>(query: string, values: unknown[]): Promise<T[]> =>
    (await db.pool.query(query, values)).rows as T[];

  return {
    db,
    events,
    services,
    scheduler,
    repository: kernel.repository,

    /**
     * Replaces one step of a workflow before its transaction starts, so a step that never returns
     * leaves no lock behind, as after the end of a process.
     */
    step: (workflow: keyof typeof steps, name: string) =>
      jest.spyOn(steps[workflow] as unknown as Record<string, WorkflowStepMethod>, name),

    /** The stored result of a finished workflow; rejects with its stored error. */
    result: <T>(workflowId: string): Promise<T> =>
      DBOS.retrieveWorkflow<T>(workflowId).getResult() as Promise<T>,

    /** The process stops and starts again; whatever still hangs in the old one stays dead. */
    async restart(change?: () => Promise<unknown>): Promise<void> {
      process++;
      await DBOS.shutdown();
      await change?.();
      await DBOS.launch();
    },

    subscribe(
      service: Subscriber,
      eventType: string,
      handle: (call: HandlerCall) => unknown,
      options: { batch?: boolean; retryPolicy?: RetryPolicy } = {},
    ) {
      const batch = options.batch === true;
      const calls: HandlerCall[] = [];
      const action = `${service}.${eventType}${batch ? ":batch" : ""}`;
      services[service].register(
        action,
        async (params, context) => {
          const {
            event,
            delivery,
            events: many,
            deliveries,
          } = params as {
            event: DomainEvent;
            delivery: EventHandlerDelivery;
            events: DomainEvent[];
            deliveries: EventHandlerDelivery[];
          };
          const call = {
            events: batch ? many : [event],
            deliveries: batch ? deliveries : [delivery],
            batch,
            context,
          };
          calls.push(call);
          return (await handle(call)) ?? { success: true };
        },
        {
          retryPolicy: options.retryPolicy ?? {
            maxAttempts: 2,
            intervalSeconds: 0.05,
            backoffRate: 1,
          },
        } as never,
      );
      const remove = () => {
        services[service].deregister(action);
        subscriptions.delete(remove);
      };
      subscriptions.add(remove);
      return { action, calls, remove };
    },

    /**
     * Intercepts the starts of one Events workflow. `replace` gets the real start and decides
     * whether the caller sees its acknowledgement, an error or nothing at all.
     */
    interceptStart(
      name: string,
      replace: (start: () => Promise<StartedWorkflow>, workflowId: string) => Promise<unknown>,
    ) {
      const start = events.startWorkflow.bind(events);
      return jest.spyOn(events, "startWorkflow").mockImplementation(((
        workflow: string,
        input: unknown,
        idempotency: never,
        startOptions: { workflowId: string },
      ) => {
        const proceed = () => start(workflow, input, idempotency, startOptions);
        return workflow === `events.${name}`
          ? replace(proceed, startOptions.workflowId)
          : proceed();
      }) as never);
    },

    /** Caps the bounded waits of the mechanism until `restore`, and collects what it asked for. */
    shortenWaits(seconds: number) {
      const requested: (number | undefined)[] = [];
      const getResult = DBOS.getResult.bind(DBOS);
      const spy = jest.spyOn(DBOS, "getResult").mockImplementation(((
        id: string,
        timeout?: number,
      ) => {
        requested.push(timeout);
        return getResult(id, timeout === undefined ? undefined : Math.min(timeout, seconds));
      }) as never);
      return { requested, restore: () => spy.mockRestore() };
    },

    /** Removes the handlers of one test. */
    reset(): void {
      for (const remove of subscriptions) {
        remove();
      }
      jest.restoreAllMocks();
    },

    /** The log of one organization; every test uses its own. */
    organization(organizationId: string = randomUUID()) {
      const scope = eventScope({ organizationId });
      const read = {
        events: () =>
          rows<EventRow>(
            `SELECT *, timestamp::timestamptz AS timestamp FROM domain_events
             WHERE scope_type='organization' AND scope_id=$1 ORDER BY dispatch_position`,
            [organizationId],
          ),
        deadLetters: () =>
          rows<Record<string, unknown>>(
            `SELECT * FROM dead_letter_queue WHERE scope_type='organization' AND scope_id=$1
             ORDER BY event_id, handler_action`,
            [organizationId],
          ),
        /** Workflows of this scope by their Events name, such as `dispatchPage`. */
        workflows: (name?: string) =>
          rows<WorkflowRow>(
            `SELECT workflow_uuid AS id, attributes->>'zaytraOperation' AS name, status
             FROM dbos.workflow_status WHERE attributes->>'zaytraOrganizationId'=$1
               AND ($2::text IS NULL OR attributes->>'zaytraOperation'='events.' || $2)
             ORDER BY created_at, workflow_uuid`,
            [organizationId, name ?? null],
          ),
      };
      return {
        ...read,
        organizationId,
        scope,
        /** Stores one event without starting its dispatch. */
        async publish(eventType: string, event: Partial<DomainEvent> = {}): Promise<string> {
          const eventId = randomUUID();
          await kernel.repository.persistPendingEvent({
            eventId,
            eventType,
            source: "media",
            emitKey: randomUUID(),
            subject: { type: "File", id: randomUUID() },
            timestamp: new Date().toISOString(),
            payload: {},
            ...event,
            context: { organizationId, correlationId: randomUUID(), ...event.context },
          });
          return eventId;
        },
        /** Publishes as an action of Media with a stable request key. */
        emit: (event: Publication) =>
          emit(
            services.media,
            { ...event, organizationId },
            {
              source: "content",
              operation: "publish",
              organizationId,
              resourceId: event.emitKey,
            },
            undefined,
          ),
        /** Runs the Media command that publishes the event from its own workflow. */
        command: (event: Publication, workflowId: string) =>
          services.media.runWorkflow<EventEmitResult>(
            "media.publish",
            { ...event, organizationId },
            { source: "content", operation: "publish", organizationId, resourceId: workflowId },
            {
              workflowId,
              workflowContext: { scope: { kind: "organization", organizationId } },
            },
          ),
        /** Waits until no coordinator of the scope runs, so the next start does not join one. */
        idle: () =>
          until(read.workflows, (found) =>
            found.every(
              ({ name, status }) =>
                !["events.dispatch", "events.dispatchFollowUp"].includes(name) ||
                status === "SUCCESS",
            ),
          ),
        dispatch: () =>
          events
            .call<{ workflowId: string }>("events.dispatch", { scope })
            .then((r) => r.workflowId),
        statuses: async () => (await read.events()).map(({ status }) => status),
        /** Waits until every event of the scope has an outcome and no workflow of it runs. */
        async settled(timeoutMs?: number): Promise<string[]> {
          await until(
            read.events,
            (found) => found.every(({ status }) => ["dispatched", "failed"].includes(status)),
            timeoutMs,
          );
          await until(
            read.workflows,
            (found) =>
              found.every(({ status }) => !["PENDING", "ENQUEUED", "DELAYED"].includes(status)),
            timeoutMs,
          );
          return (await read.events()).map(({ status }) => status);
        },
      };
    },

    async close(): Promise<void> {
      process++;
      await DBOS.shutdown();
      // The timers of the abandoned steps would keep the test process alive.
      for (const abandon of abandoned) {
        abandon(new Error("The process stopped"));
      }
      abandoned.clear();
      await registry.onModuleDestroy();
      await kernel.close();
      await db.close();
      console.debug = debug;
    },
  };
}

export type EventsRuntime = Awaited<ReturnType<typeof startEventsRuntime>>;
