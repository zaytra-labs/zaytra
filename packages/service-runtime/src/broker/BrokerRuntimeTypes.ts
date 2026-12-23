import type { Config } from "@zaytra/service-config";
import type { IdempotencyContext, WorkflowStartOptions } from "@zaytra/workflow-runtime";
import type { ActionMetadata } from "./ActionRegistry.js";
import type { BrokerCallContext } from "./BrokerCallContext.js";
import type { BrokerAdminContext, BrokerWorkflowStartOptions } from "./WorkflowAuthorization.js";

export const BROKER_PROTOCOL_VERSION = 1 as const;
export const BROKER_ACTION_PATH = "/internal/broker/v1/actions/call";
export const BROKER_WORKFLOW_START_PATH = "/internal/broker/v1/workflows/start";
export const BROKER_MANIFEST_PATH = "/internal/broker/v1/manifest";
export const BROKER_READINESS_PATH = "/internal/broker/v1/ready";

export interface BrokerRuntimeOptions {
  readonly extensions?: (
    service: string,
    registry: import("./ActionRegistry.js").ActionRegistry,
  ) => import("./ServiceBroker.js").ServiceBrokerOptions["extensions"];
  readonly config: Config;
  readonly authToken?: string;
  readonly authTokens?: Readonly<Record<string, string>>;
  readonly listenHost?: string;
  readonly listenPort?: number;
  readonly requestTimeoutMs?: number;
  readonly maxBodyBytes?: number;
  readonly manifestRefreshMs?: number;
  readonly shutdownTimeoutMs?: number;
}

export interface BrokerActionInvocation {
  readonly operation: string;
  readonly params?: unknown;
  readonly sourceService: string;
  readonly context: BrokerCallContext;
  readonly requestId: string;
  readonly deadline: number;
}

export interface BrokerWorkflowInvocation {
  readonly instanceId: string;
  readonly operation: string;
  readonly params: unknown;
  readonly sourceService: string;
  readonly idempotency: IdempotencyContext;
  readonly options?: WorkflowStartOptions;
  readonly adminContext?: BrokerAdminContext;
  readonly workflowContext?: BrokerWorkflowStartOptions["workflowContext"];
  readonly requestId: string;
  readonly deadline: number;
}

export interface BrokerManifest {
  readonly version: string;
  readonly runtime: string;
  readonly actions: Readonly<Record<string, ActionMetadata>>;
  readonly workflows: readonly string[];
}

export type BrokerErrorCategory =
  "authorization" | "validation" | "domain" | "protocol" | "transport" | "internal";

export interface BrokerWireError {
  readonly category: BrokerErrorCategory;
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
  readonly errors?: readonly {
    message: string;
    field: readonly string[] | null;
    code: string | null;
  }[];
  readonly resource?: string;
  readonly action?: string;
  readonly details?: unknown;
}

export interface BrokerWireEnvelope<T> {
  readonly version: typeof BROKER_PROTOCOL_VERSION;
  readonly requestId: string;
  readonly deadline: number;
  readonly payload: T;
}

export type BrokerWireResponse<T = unknown> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: BrokerWireError };

export class BrokerProtocolError extends Error {
  readonly code = "BROKER_PROTOCOL_ERROR";
  readonly retryable = false;
  constructor(message: string) {
    super(message);
    this.name = "BrokerProtocolError";
  }
}

export class BrokerRouteError extends Error {
  readonly code = "BROKER_ROUTE_ERROR";
  readonly retryable = false;
  constructor(message: string) {
    super(message);
    this.name = "BrokerRouteError";
  }
}

export class BrokerTransportError extends Error {
  readonly code: string;
  readonly retryable = true;
  readonly outcome: "not-applied" | "unknown";
  readonly workflowId?: string;

  constructor(
    message: string,
    options?: {
      code?: string;
      outcome?: "not-applied" | "unknown";
      workflowId?: string;
      cause?: Error;
    },
  ) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = "BrokerTransportError";
    this.code = options?.code ?? "BROKER_TRANSPORT_ERROR";
    this.outcome = options?.outcome ?? "unknown";
    this.workflowId = options?.workflowId;
  }
}

export class BrokerRemoteError extends Error {
  constructor(public readonly wire: BrokerWireError) {
    super(wire.message);
    this.name = "BrokerRemoteError";
  }
  get code(): string {
    return this.wire.code;
  }
  get retryable(): boolean {
    return this.wire.retryable;
  }
}
