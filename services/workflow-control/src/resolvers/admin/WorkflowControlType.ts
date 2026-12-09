import {
  BaseType,
  createAuthorizationMiddleware,
  createExecutor,
  type Authorizable,
} from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../../context/types.js";
import { AuthProvider } from "../../kernel/AuthProvider.js";
import type { WorkflowControlResolverRegistry } from "./ResolverRegistry.js";

export abstract class WorkflowControlType<TProps, TData = TProps>
  extends BaseType<TProps, TData, ServiceContext, WorkflowControlResolverRegistry>
  implements Authorizable
{
  readonly authProvider = new AuthProvider();

  static executor = createExecutor<ServiceContext>({
    middleware: [createAuthorizationMiddleware()],
  });
}
