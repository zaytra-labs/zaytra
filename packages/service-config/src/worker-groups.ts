import type { RuntimeConfig } from "./schema.js";

/** A runtime-level group applies only to assigned services that actually declare workflows in it. */
export function runtimeSelectsWorkerGroup(
  runtime: RuntimeConfig,
  service: string,
  group: string,
): boolean {
  return (
    runtime.roles.includes("worker") &&
    runtime.services.includes(service) &&
    Boolean(runtime.worker_groups?.includes(group))
  );
}
