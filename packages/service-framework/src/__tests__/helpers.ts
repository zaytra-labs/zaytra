import type { Config } from "@zaytra/service-config";
import type { BrokerCallContext, ServiceBroker } from "@zaytra/service-runtime";

export type Handler = (params: unknown, call: BrokerCallContext) => Promise<unknown>;

export interface FakeBroker {
  readonly serviceName: string;
  readonly actions: Map<string, Handler>;
  readonly calls: { method: string; args: unknown[] }[];
  register(action: string, handler: Handler, metadata?: unknown): void;
  call(action: string, params: unknown): Promise<unknown>;
  runWorkflow(...args: unknown[]): Promise<unknown>;
  startWorkflow(...args: unknown[]): Promise<{ workflowId: string }>;
}

/** Broker without transport: stores registered actions and records calls. */
export function fakeBroker(serviceName: string): FakeBroker & ServiceBroker {
  const actions = new Map<string, Handler>();
  const calls: { method: string; args: unknown[] }[] = [];
  const broker: FakeBroker = {
    serviceName,
    actions,
    calls,
    register(action, handler) {
      actions.set(action.includes(".") ? action : `${serviceName}.${action}`, handler);
    },
    async call(action, params) {
      calls.push({ method: "call", args: [action, params] });
      return { allowed: true };
    },
    async runWorkflow(...args) {
      calls.push({ method: "runWorkflow", args });
      return { ok: true };
    },
    async startWorkflow(...args) {
      calls.push({ method: "startWorkflow", args });
      return { workflowId: "wf-1" };
    },
  };
  return broker as FakeBroker & ServiceBroker;
}

export function testConfig(services: Record<string, unknown> = {}): Config {
  return { global: { environment: "development" }, services } as unknown as Config;
}

export const emptyDeclaration = (service: string) => ({
  service,
  roles: ["api", "worker", "scheduler"] as const,
  groups: [],
  workflows: [],
  queues: [],
});
