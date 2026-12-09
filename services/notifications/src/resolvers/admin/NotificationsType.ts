import {
  BaseType,
  createAuthorizationMiddleware,
  createExecutor,
  type Authorizable,
} from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../../context/types.js";
import { AuthProvider } from "../../kernel/Authorizable.js";
import type { ResolverRegistry } from "./ResolverRegistry.js";

export abstract class NotificationsType<TValue, TData = unknown>
  extends BaseType<TValue, TData, ServiceContext, ResolverRegistry>
  implements Authorizable
{
  readonly authProvider = new AuthProvider();

  static executor = createExecutor<ServiceContext>({
    middleware: [createAuthorizationMiddleware()],
  });
}
