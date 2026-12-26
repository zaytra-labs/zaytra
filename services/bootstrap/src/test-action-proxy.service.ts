import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import {
  ActionRegistry,
  BrokerTransportError,
  InjectBroker,
  ServiceBroker,
  type ActionHandler,
  type ActionMetadata,
} from "@zaytra/service-runtime";
import { getConfig, serviceHasRole } from "@zaytra/service-config";

type CallActionRequest = {
  action?: unknown;
  params?: unknown;
  callerService?: unknown;
};

type RunWorkflowRequest = {
  workflow?: unknown;
  params?: unknown;
  idempotencyKey?: unknown;
  workflowId?: unknown;
  queuePartitionKey?: unknown;
};

type ScopedActionOverrideRequest = {
  action?: unknown;
  projectId?: unknown;
  mode?: unknown;
  result?: unknown;
  match?: unknown;
  times?: unknown;
};

type ScopedActionOverrideMode =
  "PASS" | "THROW" | "RETRYABLE_THROW" | "RETURN" | "THROW_AFTER" | "SUPPRESS_BATCH";

type ScopedActionOverride = {
  mode: ScopedActionOverrideMode;
  result?: unknown;
  match?: ScopedActionOverrideMatch;
  calls: number;
  times?: number;
};

type ScopedActionOverrideMatch = {
  path: string;
  includes: string;
};

type ScopedAction = {
  original: ActionHandler;
  metadata?: ActionMetadata;
  overrides: Map<string, ScopedActionOverride>;
};

const DEFAULT_HOST = "127.0.0.1";
const MAX_BODY_BYTES = 1024 * 1024;
/** The quantityAction of the Stripe stand. A test overrides the number per organization. */
const PAID_SEATS = "test.paidSeats";

@Injectable()
export class TestActionProxyService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TestActionProxyService.name);
  private server: Server | null = null;
  private readonly scopedActions = new Map<string, ScopedAction>();

  constructor(
    @InjectBroker("test") private readonly broker: ServiceBroker,
    @Inject(ActionRegistry) private readonly actionRegistry: ActionRegistry,
  ) {}

  async onModuleInit(): Promise<void> {
    // Only the process that a test controls answers. The workers of the other processes call it.
    if (process.env.E2E_STRIPE_CATALOG && serviceHasRole("test", "api")) {
      this.actionRegistry.register(PAID_SEATS, async () => ({ quantity: 1 }));
    }
    if (!serviceHasRole("test", "api") && !process.env.TEST_ACTION_PROXY_PORT) {
      return;
    }
    const port = this.resolvePort();
    if (!port) {
      return;
    }

    this.server = createServer((request, response) => {
      void this.handleRequest(request, response);
    });

    await new Promise<void>((resolve, reject) => {
      this.server?.once("error", reject);
      this.server?.listen(port, DEFAULT_HOST, () => {
        this.server?.off("error", reject);
        resolve();
      });
    });

    this.logger.log(`Test action proxy listening on http://${DEFAULT_HOST}:${port}`);
  }

  async onModuleDestroy(): Promise<void> {
    for (const [action, scoped] of this.scopedActions) {
      this.actionRegistry.deregister(action);
      this.actionRegistry.register(action, scoped.original, scoped.metadata);
    }
    this.scopedActions.clear();
    this.actionRegistry.deregister(PAID_SEATS);
    if (!this.server) {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      this.server?.close((error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
    this.server = null;
  }

  private resolvePort(): number | null {
    const envPort = parsePort(process.env.TEST_ACTION_PROXY_PORT);
    if (envPort) {
      return envPort;
    }

    const config = getConfig();
    return config.services.test?.ports?.action_proxy ?? null;
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      if (request.method === "GET" && request.url === "/__test/health") {
        this.sendJson(response, 200, { ok: true });
        return;
      }

      if (request.method === "GET" && request.url === "/__test/actions") {
        this.sendJson(response, 200, {
          ok: true,
          actions: this.actionRegistry.list().sort(),
        });
        return;
      }

      if (request.method === "POST" && request.url === "/__test/actions/call") {
        const body = await readJsonBody<CallActionRequest>(request);
        const action = body.action;

        if (
          typeof action !== "string" ||
          action.trim() === "" ||
          /\.(testReceiverInfo|testControl)$/.test(action)
        ) {
          this.sendJson(response, 400, {
            ok: false,
            error: {
              code: "INVALID_ACTION",
              message: 'Request body must include non-empty string field "action"',
            },
          });
          return;
        }

        const result =
          body.callerService === undefined
            ? await this.broker.call(action, body.params)
            : await this.callActionAsService(action, body.params, body.callerService);
        this.sendJson(response, 200, { ok: true, result });
        return;
      }

      if (request.method === "POST" && request.url === "/__test/workflows/run") {
        const body = await readJsonBody<RunWorkflowRequest>(request);
        const { workflow, idempotencyKey, workflowId, queuePartitionKey } =
          requireRunWorkflowRequest(body);
        const result = await this.broker.runWorkflow(
          workflow,
          body.params,
          {
            source: "content",
            resourceId: "e2e-test-action-proxy",
            operation: idempotencyKey,
            content: { workflow, idempotencyKey, params: body.params },
          },
          workflowId || queuePartitionKey
            ? {
                ...(workflowId ? { workflowId } : {}),
                ...(queuePartitionKey ? { enqueueOptions: { queuePartitionKey } } : {}),
              }
            : undefined,
        );
        this.sendJson(response, 200, { ok: true, result });
        return;
      }

      if (request.method === "POST" && request.url === "/__test/actions/fault") {
        const body = await readJsonBody<ScopedActionOverrideRequest>(request);
        const override = requireScopedActionOverrideRequest(body);
        this.enableScopedAction(
          override.action,
          override.projectId,
          override.mode,
          override.result,
          override.match,
          override.times,
        );
        this.sendJson(response, 200, { ok: true });
        return;
      }

      if (request.method === "POST" && request.url === "/__test/actions/stats") {
        const body = await readJsonBody<ScopedActionOverrideRequest>(request);
        const { action, projectId } = requireScopedActionIdentity(body);
        this.sendJson(response, 200, {
          ok: true,
          calls: this.scopedActions.get(action)?.overrides.get(projectId)?.calls ?? 0,
        });
        return;
      }

      if (request.method === "POST" && request.url === "/__test/actions/restore") {
        const body = await readJsonBody<ScopedActionOverrideRequest>(request);
        const { action, projectId } = requireScopedActionIdentity(body);
        this.restoreScopedAction(action, projectId);
        this.sendJson(response, 200, { ok: true });
        return;
      }

      this.sendJson(response, 404, {
        ok: false,
        error: { code: "NOT_FOUND", message: "Not found" },
      });
    } catch (error) {
      this.sendJson(response, 500, {
        ok: false,
        error: serializeError(error),
      });
    }
  }

  private async callActionAsService(
    action: string,
    params: unknown,
    callerService: unknown,
  ): Promise<unknown> {
    if (typeof callerService !== "string" || !/^[a-z][a-z0-9_-]{0,63}$/.test(callerService)) {
      throw new Error('Request field "callerService" must be a valid service name');
    }
    const handler = this.actionRegistry.resolve(action);
    return handler(
      params,
      Object.freeze({ caller: Object.freeze({ kind: "action" as const, service: callerService }) }),
    );
  }

  private enableScopedAction(
    action: string,
    projectId: string,
    mode: ScopedActionOverrideMode,
    result?: unknown,
    match?: ScopedActionOverrideMatch,
    times?: number,
  ): void {
    let scoped = this.scopedActions.get(action);
    if (!scoped) {
      scoped = {
        original: this.actionRegistry.resolve(action),
        metadata: this.actionRegistry.getMetadata(action),
        overrides: new Map(),
      };
      this.actionRegistry.deregister(action);
      this.actionRegistry.register(
        action,
        async (params, context) => {
          // One batch may contain several projects. The direct E2E seed
          // suppresses only its own events, keeping the processing of other projects.
          if (action.endsWith(":batch") && params && typeof params === "object") {
            const batch = params as { events?: unknown[] };
            if (Array.isArray(batch.events)) {
              const countedProjects = new Set<string>();
              const remaining = batch.events.filter((event) => {
                const payload =
                  event && typeof event === "object"
                    ? (event as { payload?: unknown }).payload
                    : undefined;
                const projectId = scopedProjectId(payload);
                const override = projectId ? scoped!.overrides.get(projectId) : undefined;
                if (override?.mode !== "SUPPRESS_BATCH") {
                  return true;
                }
                if (!countedProjects.has(projectId!)) {
                  override.calls += 1;
                  countedProjects.add(projectId!);
                }
                return override.times !== undefined && override.calls > override.times;
              });
              if (remaining.length !== batch.events.length) {
                if (remaining.length === 0) {
                  return { success: true };
                }
                params = { ...batch, events: remaining };
              }
            }
          }
          const override = findScopedOverride(params, scoped!.overrides, context.app?.projectId);
          if (!override) {
            return scoped!.original(params, context);
          }
          override.calls += 1;
          if (override.times !== undefined && override.calls > override.times) {
            return scoped!.original(params, context);
          }
          if (override.mode === "THROW") {
            throw new Error(`Scoped e2e fault for ${action}`);
          }
          if (override.mode === "RETRYABLE_THROW") {
            throw new BrokerTransportError(`Scoped e2e fault for ${action}`, {
              outcome: "not-applied",
            });
          }
          if (override.mode === "RETURN") {
            return override.result;
          }
          const output = await scoped!.original(params, context);
          if (override.mode === "THROW_AFTER") {
            throw new BrokerTransportError(`Scoped e2e post-commit fault for ${action}`);
          }
          return output;
        },
        scoped.metadata,
      );
      this.scopedActions.set(action, scoped);
    }
    scoped.overrides.set(projectId, { mode, result, match, calls: 0, times });
  }

  private restoreScopedAction(action: string, projectId: string): void {
    const scoped = this.scopedActions.get(action);
    if (!scoped) {
      return;
    }
    scoped.overrides.delete(projectId);
    if (scoped.overrides.size > 0) {
      return;
    }

    this.actionRegistry.deregister(action);
    this.actionRegistry.register(action, scoped.original, scoped.metadata);
    this.scopedActions.delete(action);
  }

  private sendJson(response: ServerResponse, statusCode: number, payload: unknown): void {
    response.statusCode = statusCode;
    response.setHeader("content-type", "application/json; charset=utf-8");
    response.end(JSON.stringify(payload));
  }
}

async function readJsonBody<T>(request: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.byteLength;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new Error(`Request body exceeds ${MAX_BODY_BYTES} bytes`);
    }
    chunks.push(buffer);
  }

  const rawBody = Buffer.concat(chunks).toString("utf8");
  if (!rawBody.trim()) {
    return {} as T;
  }

  return JSON.parse(rawBody) as T;
}

function requireScopedActionIdentity(body: ScopedActionOverrideRequest): {
  action: string;
  projectId: string;
} {
  if (typeof body.action !== "string" || body.action.trim() === "") {
    throw new Error('Fault request must include non-empty string field "action"');
  }
  if (typeof body.projectId !== "string" || body.projectId.trim() === "") {
    throw new Error('Fault request must include non-empty string field "projectId"');
  }
  return { action: body.action, projectId: body.projectId };
}

function requireScopedActionOverrideRequest(body: ScopedActionOverrideRequest): {
  action: string;
  projectId: string;
  mode: ScopedActionOverrideMode;
  result?: unknown;
  match?: ScopedActionOverrideMatch;
  times?: number;
} {
  const identity = requireScopedActionIdentity(body);
  const mode = body.mode ?? "THROW";
  if (!isScopedActionOverrideMode(mode)) {
    throw new Error(
      'Fault request "mode" must be PASS, THROW, RETRYABLE_THROW, RETURN, THROW_AFTER, or SUPPRESS_BATCH',
    );
  }
  if (mode === "RETURN" && !("result" in body)) {
    throw new Error('Fault request with mode RETURN must include "result"');
  }
  if (mode === "SUPPRESS_BATCH" && !identity.action.endsWith(":batch")) {
    throw new Error("SUPPRESS_BATCH requires a batch event action");
  }
  if (body.times !== undefined && (!Number.isInteger(body.times) || Number(body.times) < 1)) {
    throw new Error('Fault request "times" must be a positive integer');
  }
  return {
    ...identity,
    mode,
    result: body.result,
    ...(body.times === undefined ? {} : { times: Number(body.times) }),
    ...(body.match === undefined ? {} : { match: requireScopedActionOverrideMatch(body.match) }),
  };
}

function requireScopedActionOverrideMatch(value: unknown): ScopedActionOverrideMatch {
  if (!value || typeof value !== "object") {
    throw new Error('Fault request "match" must be an object');
  }
  const match = value as Record<string, unknown>;
  if (typeof match.path !== "string" || !/^[a-zA-Z][a-zA-Z0-9_.]{0,127}$/.test(match.path)) {
    throw new Error('Fault request "match.path" must be a valid property path');
  }
  if (typeof match.includes !== "string" || match.includes.length === 0) {
    throw new Error('Fault request "match.includes" must be a non-empty string');
  }
  return { path: match.path, includes: match.includes };
}

function requireRunWorkflowRequest(body: RunWorkflowRequest): {
  workflow: string;
  idempotencyKey: string;
  workflowId?: string;
  queuePartitionKey?: string;
} {
  if (typeof body.workflow !== "string" || body.workflow.trim() === "") {
    throw new Error('Workflow request must include non-empty string field "workflow"');
  }
  if (typeof body.idempotencyKey !== "string" || body.idempotencyKey.trim() === "") {
    throw new Error('Workflow request must include non-empty string field "idempotencyKey"');
  }
  if (
    body.workflowId !== undefined &&
    (typeof body.workflowId !== "string" || body.workflowId.trim() === "")
  ) {
    throw new Error('Workflow request field "workflowId" must be a non-empty string');
  }
  if (
    body.queuePartitionKey !== undefined &&
    (typeof body.queuePartitionKey !== "string" || body.queuePartitionKey.trim() === "")
  ) {
    throw new Error('Workflow request field "queuePartitionKey" must be a non-empty string');
  }
  return {
    workflow: body.workflow,
    idempotencyKey: body.idempotencyKey,
    ...(typeof body.workflowId === "string" ? { workflowId: body.workflowId } : {}),
    ...(typeof body.queuePartitionKey === "string"
      ? { queuePartitionKey: body.queuePartitionKey }
      : {}),
  };
}

function isScopedActionOverrideMode(value: unknown): value is ScopedActionOverrideMode {
  return (
    value === "PASS" ||
    value === "THROW" ||
    value === "RETRYABLE_THROW" ||
    value === "RETURN" ||
    value === "THROW_AFTER" ||
    value === "SUPPRESS_BATCH"
  );
}

function findScopedOverride(
  params: unknown,
  overrides: ReadonlyMap<string, ScopedActionOverride>,
  appProjectId?: string,
): ScopedActionOverride | undefined {
  const projectId = appProjectId ?? scopedProjectId(params);
  const projectOverride = projectId ? overrides.get(projectId) : undefined;
  if (
    projectOverride &&
    (!projectOverride.match || matchesOverride(params, projectOverride.match))
  ) {
    return projectOverride;
  }
  return [...overrides.values()].find(
    (override) => override.match && matchesOverride(params, override.match),
  );
}

function matchesOverride(params: unknown, match: ScopedActionOverrideMatch): boolean {
  const value = match.path.split(".").reduce<unknown>((current, segment) => {
    if (!current || typeof current !== "object") {
      return undefined;
    }
    return (current as Record<string, unknown>)[segment];
  }, params);
  return typeof value === "string" && value.includes(match.includes);
}

function scopedProjectId(params: unknown): string | null {
  if (!params || typeof params !== "object") {
    return null;
  }
  const record = params as Record<string, unknown>;
  if (typeof record.projectId === "string") {
    return record.projectId;
  }
  for (const key of ["context", "params", "input"] as const) {
    if (key in record) {
      const nested = scopedProjectId(record[key]);
      if (nested) {
        return nested;
      }
    }
  }
  return null;
}

function parsePort(value: string | undefined): number | null {
  if (!value) {
    return null;
  }

  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function serializeError(error: unknown): {
  code: string;
  message: string;
  name?: string;
} {
  if (error instanceof Error) {
    return {
      code: "ACTION_PROXY_ERROR",
      name: error.name,
      message: error.message,
    };
  }

  return {
    code: "ACTION_PROXY_ERROR",
    message: String(error),
  };
}
