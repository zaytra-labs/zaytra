import type { ResourceName } from "@zaytra/rbac";
import type { TypePolicyOptions } from "./types.js";

/**
 * Class decorator that sets the static `policy` property on a type resolver.
 * Used with authorization middleware to check permissions on load/loadMany.
 *
 * @template TSelf - Type of the resolver instance for typed domain function
 * @template R - Resource type (typed to valid resources from @zaytra/rbac)
 *
 * @example
 * ```typescript
 * @TypePolicy<ProjectResolver>({
 *   resource: "project.profile",
 *   action: "read",
 *   organizationId: (resolver) => resolver.$ctx.project?.organizationId ?? null,
 *   domain: (resolver) => `project:${resolver.$props}`,
 *   onDeny: "null",
 * })
 * class ProjectResolver extends BaseResolver<string, Project | null> { }
 * ```
 */
export function TypePolicy<TSelf = unknown, R extends ResourceName = ResourceName>(
  options: TypePolicyOptions<TSelf, R>,
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return function (target: any): void {
    target.policy = options;
  };
}
