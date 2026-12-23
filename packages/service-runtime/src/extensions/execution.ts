import type { ExecutionObserverOptions } from "@zaytra/workflow-runtime";
import type { Logger } from "../types.js";

export interface RuntimeExecutionDescriptor {
  readonly service: string;
  readonly boundary: "kernel" | "transaction";
}
let factory: ((descriptor: RuntimeExecutionDescriptor) => ExecutionObserverOptions) | undefined;
const services = new Map<string, NonNullable<typeof factory>>();
let logger: Logger | undefined;

/** Process defaults belong to the composition root, never to application operations. */
export function configureRuntimeExecutionExtensions(
  next: NonNullable<typeof factory>,
  service?: string,
): () => void {
  if (service) {
    if (services.has(service)) {
      throw new Error("Service execution extensions already configured");
    }
    services.set(service, next);
    return () => {
      if (services.get(service) === next) {
        services.delete(service);
      }
    };
  }
  if (factory) {
    throw new Error("Runtime execution extensions already configured");
  }
  factory = next;
  return () => {
    if (factory === next) {
      factory = undefined;
    }
  };
}
export function runtimeExecutionExtensions(descriptor: RuntimeExecutionDescriptor) {
  return (services.get(descriptor.service) ?? factory)?.(Object.freeze({ ...descriptor })) ?? {};
}
export function configureRuntimeLogger(next: Logger): () => void {
  if (logger) {
    throw new Error("Runtime logger already configured");
  }
  logger = next;
  return () => {
    if (logger === next) {
      logger = undefined;
    }
  };
}
export function runtimeLogger(): Logger | undefined {
  return logger;
}
