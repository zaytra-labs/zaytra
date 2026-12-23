import type { BrokerTransportContext } from "./BrokerTransportContext.js";
import type { BrokerAdminContext } from "./WorkflowAuthorization.js";

export interface BrokerCaller {
  readonly kind: "action" | "event";
  readonly service: string;
}

export interface BrokerAppContext {
  readonly appCode: string;
  readonly installationId: string;
  readonly organizationId: string;
  readonly projectId: string;
  readonly appVersion: string;
  readonly grantedScopes: readonly string[];
  readonly operationId?: string;
  readonly actor?: {
    readonly type: "USER" | "APP" | "SERVICE" | "SYSTEM";
    readonly id?: string;
  };
  readonly correlationId?: string;
}

export interface BrokerCallContext {
  /** Absolute Unix time in milliseconds. Handlers should stop before starting expired work. */
  readonly deadline?: number;
  readonly transportContext?: BrokerTransportContext;
  readonly caller: BrokerCaller;
  /** Restricts nested actions while an event delivery is waiting for this invocation. */
  readonly eventHandler?: true;
  readonly app?: Readonly<BrokerAppContext>;
  readonly adminContext?: BrokerAdminContext;
  readonly correlationId?: string;
  /**
   * The caller's live read rule (`CacheLiveReason`); the receiver executes the action under the same
   * rule. `no-store` (Cache.noStore) means all reads are live; `workflow` (DBOS workflow) means all except
   * reference reads with `workflowRead: "cached"`.
   */
  readonly cache?: "no-store" | "workflow";
}

export interface BrokerCallOptions {
  /** Absolute Unix time in milliseconds. Can shorten the transport timeout. */
  readonly deadline?: number;
  readonly transportContext?: BrokerTransportContext;
  readonly meta?: Record<string, unknown>;
  readonly adminContext?: BrokerAdminContext;
}
