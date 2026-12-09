import {
  BaseType,
  createExecutor,
  createAuthorizationMiddleware,
  type Authorizable,
} from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../../context/types.js";
import { AuthProvider } from "../../kernel/Authorizable.js";
import type { ResolverRegistry } from "./ResolverRegistry.js";

/**
 * Base resolver class with pre-configured ServiceContext and executor.
 *
 * @template TValue - The type of the input value passed to the constructor
 * @template TData - The type of the loaded data entity
 *
 * @example
 * ```typescript
 * class FileResolver extends MediaType<string, File | null> {
 *   @Cache({ cacheName: "media:file", key: (r) => r.value })
 *   async $preload() {
 *     return this.$ctx.loaders.file.load(this.$props);
 *   }
 * }
 * ```
 */
export abstract class MediaType<TValue, TData = unknown>
  extends BaseType<TValue, TData, ServiceContext, ResolverRegistry>
  implements Authorizable
{
  readonly authProvider = new AuthProvider();

  static executor = createExecutor<ServiceContext>({
    middleware: [createAuthorizationMiddleware()],
  });
}
