import {
  BaseType,
  createExecutor,
  createAuthorizationMiddleware,
  Authorizable,
} from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../../context/types.js";
import { AuthProvider } from "../../kernel/Authorizable.js";
import type { ResolverRegistry } from "./ResolverRegistry.js";

/**
 * Base resolver class with pre-configured ServiceContext, executor, and authorization support.
 *
 * Use @TypePolicy decorator to enable authorization check on load/loadMany.
 * Supports project name resolution via NameResolver cache.
 *
 * @template TValue - The type of the input value passed to the constructor
 * @template TData - The type of the loaded data entity
 *
 * @example
 * ```typescript
 * @TypePolicy<ProjectResolver>({
 *   resource: "project",
 *   action: "read",
 *   organizationId: (resolver) => resolver.$ctx.project?.organizationId ?? null,
 *   domain: (resolver) => `project:${resolver.$props}`,
 *   onDeny: "null",
 * })
 * class ProjectResolver extends BaseResolver<string, Project | null> {
 *   // ...
 * }
 * ```
 */
export abstract class BaseResolver<TValue, TData = unknown>
  extends BaseType<TValue, TData, ServiceContext, ResolverRegistry>
  implements Authorizable
{
  /**
   * Authorization provider for @Policy decorator.
   */
  readonly authProvider = new AuthProvider();

  /**
   * Executor with authorization middleware.
   */
  static executor = createExecutor<ServiceContext>({
    middleware: [createAuthorizationMiddleware()],
  });
}
