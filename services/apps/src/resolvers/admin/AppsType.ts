import {
  BaseType,
  createAuthorizationMiddleware,
  createExecutor,
  type Authorizable,
} from "@zaytra/graphql-resolver";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  type GlobalIdType,
} from "@zaytra/graphql-global-id";
import type { ServiceContext } from "../../context/types.js";
import { AuthProvider } from "../../kernel/Authorizable.js";
import type { ResolverRegistry } from "./ResolverRegistry.js";

/**
 * Base resolver for the Apps admin control plane.
 */
export abstract class AppsType<TValue, TData = unknown>
  extends BaseType<TValue, TData, ServiceContext, ResolverRegistry>
  implements Authorizable
{
  readonly authProvider = new AuthProvider();

  static executor = createExecutor<ServiceContext>({
    middleware: [createAuthorizationMiddleware()],
  });

  protected encodeId(id: string, type: GlobalIdType): string {
    return encodeGlobalIdByType(id, type);
  }

  protected decodeId(globalId: string, type: GlobalIdType): string {
    return decodeGlobalIdByType(globalId, type);
  }
}
