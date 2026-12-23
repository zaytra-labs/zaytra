import { Cache, CacheSession, captureCacheEnvelope } from "@zaytra/cache";
import { normalizeBrokerTransportContext } from "./BrokerTransportContext.js";
import { assertWorkflowReadScope } from "./WorkflowReadAuthorization.js";
import type { WorkflowReadScope } from "./WorkflowAuthorization.js";
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import {
  toOperationError,
  WorkflowResultUnavailableError,
  type WorkflowRegistry,
} from "@zaytra/workflow-runtime";
import {
  resolveServiceRuntime,
  getRuntimeAssignment,
  getLocalServiceNames,
  runtimeCanRepresent,
} from "@zaytra/service-config";
import { AuthorizationError } from "../decorators/Authorize.js";
import { ValidationError } from "../decorators/ZodSchema.js";
import { ActionRegistry } from "./ActionRegistry.js";
import { BrokerDirectory } from "./BrokerDirectory.js";
import type { BrokerWorkflowStartOptions } from "./WorkflowAuthorization.js";
import type {
  BrokerActionInvocation,
  BrokerManifest,
  BrokerRuntimeOptions,
  BrokerWireEnvelope,
  BrokerWireError,
  BrokerWorkflowInvocation,
} from "./BrokerRuntimeTypes.js";
import {
  BROKER_ACTION_PATH,
  BROKER_MANIFEST_PATH,
  BROKER_PROTOCOL_VERSION,
  BROKER_READINESS_PATH,
  BROKER_WORKFLOW_START_PATH,
  BrokerProtocolError,
  BrokerRouteError,
  BrokerTransportError,
} from "./BrokerRuntimeTypes.js";
import { operationService } from "./BrokerRuntimeRouter.js";
import { reviveWorkflowAuthorizationError } from "./ServiceBroker.js";

const ACTIVE_WORKFLOW_STATUSES = new Set(["PENDING", "ENQUEUED", "RUNNING", "DELAYED", "UNKNOWN"]);

export class BrokerHttpServer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(BrokerHttpServer.name);
  private readonly server: Server;
  private accepting = false;
  private shutdown?: Promise<void>;

  constructor(
    private readonly options: BrokerRuntimeOptions,
    private readonly directory: BrokerDirectory,
    private readonly actions: ActionRegistry,
    private readonly workflows: WorkflowRegistry | null,
  ) {
    this.server = createServer((request, response) => void this.handle(request, response));
  }

  async onApplicationBootstrap(): Promise<void> {
    const current = getRuntimeAssignment(this.options.config);
    if (!current.roles.includes("api") || !current.broker) {
      throw new Error("Broker listener requires API role");
    }
    const endpoint = new URL(current.broker.base_url);
    const configuredPort = process.env.ZAYTRA_BROKER_PORT ?? endpoint.port;
    const port = this.options.listenPort ?? Number(configuredPort || defaultPort(endpoint));
    const host = this.options.listenHost ?? process.env.ZAYTRA_BROKER_HOST ?? "0.0.0.0";

    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => reject(error);
      this.server.once("error", onError);
      this.server.listen(port, host, () => {
        this.server.off("error", onError);
        resolve();
      });
    });
    const address = this.server.address();
    const listeningPort = typeof address === "object" && address ? address.port : port;
    this.logger.log(`Broker listening on ${host}:${listeningPort}`);
  }

  onModuleDestroy(): Promise<void> {
    this.accepting = false;
    this.shutdown ??= new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.server.closeAllConnections();
        resolve();
      }, this.options.shutdownTimeoutMs ?? 30_000);
      this.server.close(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    return this.shutdown;
  }

  address(): ReturnType<Server["address"]> {
    return this.server.address();
  }

  markReady(): void {
    this.accepting = true;
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", "http://broker.internal");
    if (request.method === "GET" && url.pathname === BROKER_READINESS_PATH) {
      return sendJson(response, this.accepting ? 204 : 503, undefined);
    }
    if (!this.accepting) {
      return sendFailure(response, 503, transportError("Runtime is stopping"));
    }
    let operation: string | undefined;
    try {
      this.authenticate(request);
      this.validateTransportHeaders(request);
      if (request.method === "GET" && url.pathname === BROKER_MANIFEST_PATH) {
        return sendSuccess(response, 200, this.createManifest());
      }
      if (request.method === "POST" && url.pathname === BROKER_ACTION_PATH) {
        const envelope = await this.readEnvelope<BrokerActionInvocation>(request);
        operation = envelope.payload.operation;
        validateInvocationRequestId(envelope);
        this.validateInvocation(
          request,
          envelope.payload.sourceService,
          envelope.payload.operation,
        );
        this.logger.debug(
          `[${envelope.requestId}] ${envelope.payload.sourceService} -> ${envelope.payload.operation}`,
        );
        const context = validateActionContext(
          envelope.payload,
          envelope.requestId,
          envelope.deadline,
        );
        const provenance =
          this.options.config.runtimes[header(request, "x-zaytra-runtime")]!.provenance;
        if (
          (context.caller.kind === "event" && !provenance.includes("events")) ||
          (context.app && !provenance.includes("apps"))
        ) {
          throw new BrokerProtocolError("Runtime is not authorized to create provenance");
        }
        const broker = this.directory.resolve(operationService(envelope.payload.operation));
        const dispatch = () =>
          CacheSession.run(() =>
            captureCacheEnvelope(() =>
              broker.dispatchAction(envelope.payload.operation, envelope.payload.params, context),
            ),
          );
        let result;
        if (context.cache === "no-store") {
          result = await Cache.noStore(dispatch);
        } else if (context.cache === "workflow") {
          result = await Cache.workflowReads(dispatch);
        } else {
          result = await dispatch();
        }
        return sendSuccess(response, 200, result);
      }
      if (request.method === "POST" && url.pathname === BROKER_WORKFLOW_START_PATH) {
        const envelope = await this.readEnvelope<BrokerWorkflowInvocation>(request);
        operation = envelope.payload.operation;
        validateInvocationRequestId(envelope);
        this.validateInvocation(
          request,
          envelope.payload.sourceService,
          envelope.payload.operation,
        );
        this.logger.debug(
          `[${envelope.requestId}] ${envelope.payload.sourceService} -> ${envelope.payload.operation}`,
        );
        const broker = this.directory.resolve(operationService(envelope.payload.operation));
        if (
          !this.workflows ||
          envelope.payload.instanceId !== this.workflows.instanceId ||
          (envelope.payload.options &&
            ("adminContext" in envelope.payload.options ||
              "workflowContext" in envelope.payload.options))
        ) {
          throw new BrokerProtocolError("Invalid workflow deployment or options");
        }
        const options: BrokerWorkflowStartOptions = {
          ...envelope.payload.options,
          ...(envelope.payload.adminContext ? { adminContext: envelope.payload.adminContext } : {}),
          ...(envelope.payload.workflowContext
            ? { workflowContext: envelope.payload.workflowContext }
            : {}),
        };
        const result = await broker.dispatchWorkflowStart(
          envelope.payload.operation,
          envelope.payload.params,
          envelope.payload.idempotency,
          options,
          envelope.payload.sourceService,
        );
        return sendSuccess(response, 202, result);
      }
      const workflowRoute = parseWorkflowRoute(url.pathname);
      if (request.method === "GET" && workflowRoute) {
        if (!this.workflows) {
          throw new BrokerProtocolError("Workflow runtime is unavailable");
        }
        const scope = JSON.parse(
          Buffer.from(header(request, "x-zaytra-workflow-scope"), "base64url").toString("utf8"),
        ) as WorkflowReadScope;
        operation = scope.operation;
        this.validateInvocation(request, scope.sourceService, scope.operation);
        const handle = this.workflows.retrieve(workflowRoute.workflowId);
        const status = await handle.getStatus();
        if (status) {
          assertWorkflowReadScope(status.attributes, scope, this.workflows.instanceId);
        }
        if (workflowRoute.kind === "status") {
          return sendSuccess(response, 200, status);
        }
        if (!status) {
          // An accepted workflow without a row has finished and been removed by retention.
          throw new WorkflowResultUnavailableError(workflowRoute.workflowId);
        }
        const statusName = String(status.status);
        if (ACTIVE_WORKFLOW_STATUSES.has(statusName)) {
          return sendSuccess(response, 202, { pending: true });
        }
        const result = await handle.getResult();
        return sendSuccess(response, 200, { pending: false, result });
      }
      sendFailure(response, 404, protocolError("Broker endpoint not found"));
    } catch (error) {
      const wire = serializeError(reviveWorkflowAuthorizationError(error));
      const status = errorStatus(wire);
      const fields = {
        error,
        method: request.method,
        route: url.pathname,
        operation,
        status_code: status,
        result_code: wire.code,
      };
      if (status >= 500) {
        this.logger.error(fields, "HTTP handler failed");
      } else {
        this.logger.warn(fields, "HTTP handler failed");
      }
      sendFailure(response, status, wire);
    }
  }

  private authenticate(request: IncomingMessage): void {
    const sourceRuntime = header(request, "x-zaytra-runtime");
    const expected =
      this.options.authTokens?.[sourceRuntime] ??
      (sourceRuntime === this.options.config.global.runtime ? this.options.authToken : undefined);
    if (!expected) {
      throw new AuthorizationError(
        [{ code: "UNAUTHENTICATED", message: "Unknown runtime credential", field: null }],
        "broker.runtime",
        "invoke",
      );
    }
    const value = request.headers.authorization;
    const actual = value?.startsWith("Bearer ") ? value.slice(7) : "";
    const left = Buffer.from(expected);
    const right = Buffer.from(actual);
    if (left.length !== right.length || !timingSafeEqual(left, right)) {
      throw new AuthorizationError(
        [{ code: "UNAUTHENTICATED", message: "Invalid runtime credential", field: null }],
        "broker.runtime",
        "invoke",
      );
    }
  }

  private validateInvocation(
    request: IncomingMessage,
    sourceService: string,
    operation: string,
  ): void {
    if (!sourceService || typeof sourceService !== "string") {
      throw new BrokerProtocolError("Source service is required");
    }
    if (!operation || typeof operation !== "string") {
      throw new BrokerProtocolError("Broker operation is required");
    }
    const sourceRuntime = header(request, "x-zaytra-runtime");
    let sourceRuntimeConfig;
    try {
      sourceRuntimeConfig = resolveServiceRuntime(this.options.config, sourceService);
    } catch {
      sourceRuntimeConfig = undefined;
    }
    if (
      !sourceRuntimeConfig ||
      !runtimeCanRepresent(this.options.config, sourceRuntime, sourceService)
    ) {
      throw new AuthorizationError(
        [{ code: "FORBIDDEN", message: "Runtime cannot represent source service", field: null }],
        "broker.runtime",
        "invoke",
      );
    }
    const targetName = operationService(operation);
    let targetRuntimeConfig;
    try {
      targetRuntimeConfig = resolveServiceRuntime(this.options.config, targetName);
    } catch {
      targetRuntimeConfig = undefined;
    }
    if (!targetRuntimeConfig || targetRuntimeConfig.location !== "local") {
      throw new BrokerRouteError(`Runtime does not own service "${targetName}"`);
    }
  }

  private validateTransportHeaders(request: IncomingMessage): void {
    header(request, "x-zaytra-request-id");
    const deadline = Number(header(request, "x-zaytra-deadline"));
    if (!Number.isFinite(deadline)) {
      throw new BrokerProtocolError("Invalid broker deadline");
    }
    if (Date.now() >= deadline) {
      throw new BrokerProtocolError("Broker deadline exceeded");
    }
  }

  private async readEnvelope<T>(request: IncomingMessage): Promise<BrokerWireEnvelope<T>> {
    const max = this.options.maxBodyBytes ?? 1_048_576;
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > max) {
        throw new BrokerProtocolError("Broker request is too large");
      }
      chunks.push(buffer);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new BrokerProtocolError("Broker request body must be valid JSON");
    }
    if (!parsed || typeof parsed !== "object") {
      throw new BrokerProtocolError("Invalid broker envelope");
    }
    const value = parsed as Partial<BrokerWireEnvelope<T>>;
    if (value.version !== BROKER_PROTOCOL_VERSION) {
      throw new BrokerProtocolError("Unsupported broker protocol version");
    }
    if (typeof value.requestId !== "string" || !value.requestId) {
      throw new BrokerProtocolError("Broker request ID is required");
    }
    if (typeof value.deadline !== "number" || !Number.isFinite(value.deadline)) {
      throw new BrokerProtocolError("Broker deadline is required");
    }
    if (Date.now() >= value.deadline) {
      throw new BrokerProtocolError("Broker deadline exceeded");
    }
    if (value.requestId !== header(request, "x-zaytra-request-id")) {
      throw new BrokerProtocolError("Broker request ID mismatch");
    }
    if (value.deadline !== Number(header(request, "x-zaytra-deadline"))) {
      throw new BrokerProtocolError("Broker deadline mismatch");
    }
    if (!("payload" in value) || !value.payload || typeof value.payload !== "object") {
      throw new BrokerProtocolError("Broker payload is required");
    }
    return value as BrokerWireEnvelope<T>;
  }

  private createManifest(): BrokerManifest {
    const localServices = new Set(
      getLocalServiceNames(this.options.config).map(
        (name) => this.options.config.services[name]!.broker_name ?? name,
      ),
    );
    const actionNames = this.actions
      .list()
      .filter((name) => localServices.has(operationService(name)))
      .sort();
    const actions = Object.fromEntries(
      actionNames.map((name) => [name, this.actions.getMetadata(name) ?? {}]),
    );
    const workflows = (this.workflows?.list() ?? [])
      .filter((name) => localServices.has(operationService(name)))
      .sort();
    const content = JSON.stringify({ actions, workflows });
    return {
      version: createHash("sha256").update(content).digest("hex"),
      runtime: this.options.config.global.runtime,
      actions,
      workflows,
    };
  }
}

function validateActionContext(
  invocation: BrokerActionInvocation,
  requestId: string,
  deadline: number,
): BrokerActionInvocation["context"] {
  if (!invocation.context || typeof invocation.context !== "object" || !invocation.context.caller) {
    throw new BrokerProtocolError("Broker caller context is required");
  }
  if (invocation.context.caller.kind !== "action" && invocation.context.caller.kind !== "event") {
    throw new BrokerProtocolError("Unsupported broker caller kind");
  }
  if (
    invocation.context.cache !== undefined &&
    invocation.context.cache !== "no-store" &&
    invocation.context.cache !== "workflow"
  ) {
    throw new BrokerProtocolError("Invalid broker cache mode");
  }
  if (invocation.context.eventHandler !== undefined && invocation.context.eventHandler !== true) {
    throw new BrokerProtocolError("Invalid event handler context");
  }
  if (typeof invocation.context.caller.service !== "string" || !invocation.context.caller.service) {
    throw new BrokerProtocolError("Broker caller service is required");
  }
  if (
    invocation.context.caller.kind === "action" &&
    invocation.context.caller.service !== invocation.sourceService
  ) {
    throw new AuthorizationError(
      [{ code: "FORBIDDEN", message: "Caller service mismatch", field: null }],
      "broker.runtime",
      "invoke",
    );
  }
  if (invocation.context.caller.kind === "event" && invocation.sourceService !== "events") {
    throw new AuthorizationError(
      [{ code: "FORBIDDEN", message: "Only Events can represent event producers", field: null }],
      "broker.runtime",
      "invoke",
    );
  }
  if (invocation.context.app && invocation.sourceService !== "apps") {
    throw new AuthorizationError(
      [{ code: "FORBIDDEN", message: "Only Apps can create App provenance", field: null }],
      "broker.runtime",
      "invoke",
    );
  }
  return Object.freeze({
    ...invocation.context,
    ...(invocation.context.deadline !== undefined ? { deadline } : {}),
    transportContext: normalizeBrokerTransportContext(invocation.context.transportContext),
    caller: Object.freeze({ ...invocation.context.caller }),
    ...(invocation.context.app ? { app: Object.freeze({ ...invocation.context.app }) } : {}),
    correlationId: requestId,
  });
}

function validateInvocationRequestId(
  envelope: BrokerWireEnvelope<{ readonly requestId: string }>,
): void {
  if (envelope.payload.requestId !== envelope.requestId) {
    throw new BrokerProtocolError("Broker payload request ID mismatch");
  }
}

function parseWorkflowRoute(
  pathname: string,
): { workflowId: string; kind: "status" | "result" } | null {
  const match = pathname.match(/^\/internal\/broker\/v1\/workflows\/([^/]+)(\/result)?$/);
  if (!match) {
    return null;
  }
  return { workflowId: decodeURIComponent(match[1]!), kind: match[2] ? "result" : "status" };
}

function header(request: IncomingMessage, name: string): string {
  const value = request.headers[name];
  if (typeof value !== "string" || !value) {
    throw new BrokerProtocolError(`Missing ${name} header`);
  }
  return value;
}

function defaultPort(url: URL): number {
  return url.protocol === "https:" ? 443 : 80;
}

function serializeError(error: unknown): BrokerWireError {
  if (error instanceof AuthorizationError) {
    return {
      category: "authorization",
      code: error.errors[0]?.code ?? "FORBIDDEN",
      message: error.message,
      retryable: false,
      errors: error.errors,
      resource: error.resource,
      action: error.action,
    };
  }
  if (error instanceof ValidationError) {
    return {
      category: "validation",
      code: "INVALID_INPUT",
      message: error.message,
      retryable: false,
      errors: error.errors,
    };
  }
  // Durable workflow results may restore only OperationError data, without a prototype.
  const failure = toOperationError(error);
  if (failure.name === "KernelError" && failure.code) {
    return {
      category: "domain",
      code: failure.code,
      message: failure.message,
      retryable: failure.retryable,
      details: failure.details,
    };
  }
  if (error instanceof WorkflowResultUnavailableError) {
    return { category: "domain", code: error.code, message: error.message, retryable: false };
  }
  if (error instanceof BrokerProtocolError || error instanceof BrokerRouteError) {
    return { category: "protocol", code: error.code, message: error.message, retryable: false };
  }
  if (error instanceof BrokerTransportError) {
    return {
      category: "transport",
      code: error.code,
      message: "Broker transport unavailable",
      retryable: true,
    };
  }
  return {
    category: "internal",
    code: "BROKER_INTERNAL_ERROR",
    message: "Broker operation failed",
    retryable: false,
  };
}

function protocolError(message: string): BrokerWireError {
  return { category: "protocol", code: "BROKER_PROTOCOL_ERROR", message, retryable: false };
}

function transportError(message: string): BrokerWireError {
  return { category: "transport", code: "BROKER_UNAVAILABLE", message, retryable: true };
}

function errorStatus(error: BrokerWireError): number {
  if (error.category === "authorization") {
    return error.code === "UNAUTHENTICATED" ? 401 : 403;
  }
  if (error.category === "validation" || error.category === "protocol") {
    return 400;
  }
  if (error.category === "domain") {
    return 409;
  }
  if (error.category === "transport") {
    return 503;
  }
  return 500;
}

function sendSuccess(response: ServerResponse, status: number, data: unknown): void {
  sendJson(response, status, { ok: true, data });
}

function sendFailure(response: ServerResponse, status: number, error: BrokerWireError): void {
  sendJson(response, status, { ok: false, error });
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  if (response.headersSent) {
    return;
  }
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(body));
}
