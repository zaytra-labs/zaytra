import {
  BaseType,
  createAuthorizationMiddleware,
  createExecutor,
  type Authorizable,
} from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../../context/types.js";
import { AuthProvider } from "../../kernel/Authorizable.js";
import type { ResolverRegistry } from "./ResolverRegistry.js";

export abstract class AuditType<TValue, TData = unknown>
  extends BaseType<TValue, TData, ServiceContext, ResolverRegistry>
  implements Authorizable
{
  readonly authProvider = new AuthProvider();

  protected includeCount = true;
  static executor = createExecutor<ServiceContext>({
    middleware: [
      createAuthorizationMiddleware(),
      {
        async afterCreate({ instance, query }) {
          if (instance instanceof AuditType && query) {
            instance.includeCount =
              !!query.fields?.includes("totalCount") ||
              Object.entries(query.populate ?? {}).some(
                ([field, selection]) => (selection.fieldName ?? field) === "totalCount",
              );
          }
        },
      },
    ],
  });
}
