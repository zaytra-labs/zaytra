import { Logger } from "@nestjs/common";
import type { WorkflowReadScope } from "./WorkflowAuthorization.js";
import type {
  BrokerActionInvocation,
  BrokerManifest,
  BrokerRuntimeOptions,
  BrokerWireEnvelope,
  BrokerWireResponse,
  BrokerWorkflowInvocation,
} from "./BrokerRuntimeTypes.js";
import {
  BROKER_ACTION_PATH,
  BROKER_MANIFEST_PATH,
  BROKER_PROTOCOL_VERSION,
  BROKER_WORKFLOW_START_PATH,
  BrokerRemoteError,
  BrokerProtocolError,
  BrokerTransportError,
} from "./BrokerRuntimeTypes.js";
import { AuthorizationError } from "../decorators/Authorize.js";
import { ValidationError } from "../decorators/ZodSchema.js";
import { KernelError } from "../types.js";

export class BrokerHttpClient {
  private readonly logger = new Logger(BrokerHttpClient.name);
  constructor(private readonly runtime: BrokerRuntimeOptions) {}

  callAction<T>(baseUrl: string, invocation: BrokerActionInvocation): Promise<T> {
    return this.request<T>(baseUrl, BROKER_ACTION_PATH, "POST", invocation, invocation.deadline);
  }

  startWorkflow(
    baseUrl: string,
    invocation: BrokerWorkflowInvocation,
  ): Promise<{ workflowId: string; status: "started" }> {
    return this.request(
      baseUrl,
      BROKER_WORKFLOW_START_PATH,
      "POST",
      invocation,
      invocation.deadline,
    );
  }

  getWorkflowStatus<T>(
    baseUrl: string,
    workflowId: string,
    deadline: number,
    scope: WorkflowReadScope,
  ): Promise<T> {
    return this.request(
      baseUrl,
      `/internal/broker/v1/workflows/${encodeURIComponent(workflowId)}`,
      "GET",
      undefined,
      deadline,
      false,
      scope,
    );
  }

  getWorkflowResult<T>(
    baseUrl: string,
    workflowId: string,
    deadline: number,
    scope: WorkflowReadScope,
  ): Promise<{ pending: true } | { pending: false; result: T }> {
    return this.request(
      baseUrl,
      `/internal/broker/v1/workflows/${encodeURIComponent(workflowId)}/result`,
      "GET",
      undefined,
      deadline,
      true,
      scope,
    );
  }

  getManifest(baseUrl: string, deadline: number): Promise<BrokerManifest> {
    return this.request(baseUrl, BROKER_MANIFEST_PATH, "GET", undefined, deadline);
  }

  private async request<T>(
    baseUrl: string,
    path: string,
    method: "GET" | "POST",
    payload: unknown,
    deadline: number,
    acceptPending = false,
    scope?: WorkflowReadScope,
  ): Promise<T> {
    const timeout = Math.max(1, deadline - Date.now());
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    const requestId =
      payload && typeof payload === "object" && "requestId" in payload
        ? String(payload.requestId)
        : crypto.randomUUID();
    const envelope: BrokerWireEnvelope<unknown> | undefined =
      method === "POST"
        ? { version: BROKER_PROTOCOL_VERSION, requestId, deadline, payload }
        : undefined;
    const encodedBody = envelope ? encodeJson(envelope) : undefined;

    try {
      const response = await fetch(new URL(path, `${baseUrl}/`), {
        method,
        signal: controller.signal,
        headers: {
          accept: "application/json",
          ...(scope
            ? {
                "x-zaytra-workflow-scope": Buffer.from(JSON.stringify(scope)).toString("base64url"),
              }
            : {}),
          ...(method === "POST" ? { "content-type": "application/json" } : {}),
          "x-zaytra-runtime": this.runtime.config.global.runtime,
          "x-zaytra-request-id": requestId,
          "x-zaytra-deadline": String(deadline),
          ...(this.runtime.authToken ? { authorization: `Bearer ${this.runtime.authToken}` } : {}),
        },
        ...(encodedBody ? { body: encodedBody } : {}),
      });
      const responseBody = (await response.json()) as BrokerWireResponse<T>;
      if (response.status === 202 && acceptPending) {
        return { pending: true } as T;
      }
      if (!responseBody || typeof responseBody !== "object" || !("ok" in responseBody)) {
        throw new BrokerTransportError("Broker returned an invalid response", {
          code: "BROKER_INVALID_RESPONSE",
        });
      }
      if (!responseBody.ok) {
        throw reviveRemoteError(responseBody.error);
      }
      if (!response.ok) {
        throw new BrokerTransportError(`Broker returned HTTP ${response.status}`, {
          code: "BROKER_HTTP_ERROR",
        });
      }
      return responseBody.data;
    } catch (error) {
      if (
        error instanceof AuthorizationError ||
        error instanceof ValidationError ||
        error instanceof KernelError ||
        error instanceof BrokerProtocolError ||
        error instanceof BrokerRemoteError
      ) {
        throw error;
      }
      const operation = brokerOperation(payload) ?? scope?.operation;
      const failure =
        error instanceof BrokerTransportError
          ? error
          : new BrokerTransportError(
              error instanceof Error ? error.message : "Broker request failed",
              {
                code: controller.signal.aborted ? "BROKER_DEADLINE_EXCEEDED" : undefined,
                cause: error instanceof Error ? error : undefined,
              },
            );
      this.logger.warn(
        {
          error: failure,
          target: safeOrigin(baseUrl),
          route: path.replace(/\/workflows\/[^/]+/, "/workflows/:workflowId"),
          method,
          operation,
          target_service: operation?.includes(".") ? operation.split(".")[0] : undefined,
          result_code: failure.code,
          request_id: requestId,
        },
        "Broker request failed",
      );
      throw failure;
    } finally {
      clearTimeout(timer);
    }
  }
}

function safeOrigin(baseUrl: string): string | undefined {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return undefined;
  }
}

function brokerOperation(payload: unknown): string | undefined {
  return payload && typeof payload === "object" && "operation" in payload
    ? String((payload as { operation: unknown }).operation)
    : undefined;
}

function encodeJson(value: unknown): string {
  try {
    assertJsonCompatible(value, new Set(), false);
    return JSON.stringify(value);
  } catch (error) {
    if (error instanceof BrokerProtocolError) {
      throw error;
    }
    throw new BrokerProtocolError("Broker payload must contain only JSON-compatible values");
  }
}

function assertJsonCompatible(value: unknown, ancestors: Set<object>, arrayElement: boolean): void {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return;
  }
  if (value === undefined && !arrayElement) {
    return;
  }
  if (typeof value !== "object") {
    throw new BrokerProtocolError("Broker payload must contain only JSON-compatible values");
  }
  if (ancestors.has(value)) {
    throw new BrokerProtocolError("Broker payload must not contain circular references");
  }
  if (!Array.isArray(value)) {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new BrokerProtocolError("Broker payload must contain only JSON-compatible values");
    }
  }
  ancestors.add(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      assertJsonCompatible(item, ancestors, true);
    }
  } else {
    for (const item of Object.values(value as Record<string, unknown>)) {
      assertJsonCompatible(item, ancestors, false);
    }
  }
  ancestors.delete(value);
}

function reviveRemoteError(error: BrokerRemoteError["wire"]): Error {
  if (error.category === "transport" && error.code === "AUTH_UNAVAILABLE") {
    return new BrokerTransportError(error.message, { code: error.code, outcome: "not-applied" });
  }
  if (error.category === "validation" && error.errors) {
    return new ValidationError(
      error.errors.map((item) => ({ ...item, field: item.field ? [...item.field] : null })),
    );
  }
  if (error.category === "authorization" && error.errors && error.resource && error.action) {
    const denial = new AuthorizationError(
      error.errors.map((item) => ({ ...item, field: item.field ? [...item.field] : null })),
      error.resource,
      error.action,
    );
    // Only restore the public reason that workflowDenied included in both representations.
    const reason = denial.errors[0]?.message;
    if (
      denial.resource === "workflow" &&
      denial.action === "run" &&
      reason &&
      error.message === `${denial.message}: ${reason}`
    ) {
      denial.message = error.message;
    }
    return denial;
  }
  if (error.category === "domain") {
    return new KernelError(error.message, error.code, error.details, {
      retryable: error.retryable,
    });
  }
  return new BrokerRemoteError(error);
}
