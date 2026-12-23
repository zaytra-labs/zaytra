import { attachAuthorizationMetrics } from "./authorization.js";
import { setAuthorizationMetricSink } from "@zaytra/rbac";
import { attachCacheMetrics } from "./cache.js";
import { setCacheMetricSink } from "@zaytra/cache";
import {
  ObservabilityConfigSchema,
  observabilityConfigurationError,
  type ObservabilityConfig,
} from "@zaytra/service-config";
import { createMetricRegistry } from "./registry.js";
import { createMetrics, type Metrics } from "./metrics.js";
import type { RuntimeRole } from "./contracts.js";

let owner: object | undefined;
export function createObservabilityRuntime(options: {
  config?: ObservabilityConfig;
  roles: readonly RuntimeRole[];
  version: string;
  commit: string;
}) {
  const parsed = ObservabilityConfigSchema.safeParse(options.config);
  if (!parsed.success) {
    // Never include values, union errors or the original Zod error (which may contain secrets).
    throw observabilityConfigurationError(parsed.error);
  }
  const enabled = parsed.data?.enabled === true && parsed.data.metrics?.enabled === true;
  let registry: ReturnType<typeof createMetricRegistry> | undefined;
  let metrics: Metrics | undefined;
  let disposed = false;
  let ready = false;
  const identity = {};
  const roles = [...new Set(options.roles)];
  return {
    get metrics() {
      return metrics;
    },
    get ready() {
      return ready;
    },
    init() {
      if (disposed) {
        throw new Error("Observability runtime has been disposed");
      }
      if (!enabled || registry) {
        return;
      }
      if (owner) {
        throw new Error("Observability already has a process owner");
      }
      owner = identity;
      try {
        registry = createMetricRegistry();
        metrics = createMetrics(registry);
        attachCacheMetrics(registry);
        attachAuthorizationMetrics(registry);
        registry.init();
        for (const role of roles) {
          metrics.runtimeInfo.set({ role, version: options.version, commit: options.commit }, 1);
          metrics.runtimeReady.set({ role }, ready ? 1 : 0);
        }
      } catch (error) {
        setAuthorizationMetricSink(undefined);
        registry?.dispose();
        registry = undefined;
        metrics = undefined;
        owner = undefined;
        throw error;
      }
    },
    setReady(value: boolean) {
      ready = !disposed && value;
      for (const role of roles) {
        metrics?.runtimeReady.set({ role }, ready ? 1 : 0);
      }
    },
    async exposition() {
      if (!registry || disposed) {
        return undefined;
      }
      return {
        contentType: registry.registry.contentType,
        body: await registry.registry.metrics(),
      };
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      if (owner === identity) {
        setAuthorizationMetricSink(undefined);
        setCacheMetricSink(() => {});
      }
      ready = false;
      registry?.dispose();
      registry = undefined;
      metrics = undefined;
      if (owner === identity) {
        owner = undefined;
      }
    },
  };
}
export type ObservabilityRuntime = ReturnType<typeof createObservabilityRuntime>;
