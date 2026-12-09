import { appGraphQL, defineApp } from "@zaytra/app-sdk";
import { decodeGlobalIdByType } from "@zaytra/graphql-global-id";
import { SMTP_CONNECTION_GLOBAL_ID_TYPE } from "./globalId.js";
import { smtpManifest } from "../app.manifest.js";
import { SmtpApp } from "./SmtpApp.js";
import {
  assertSmtpAdminAccess,
  createSmtpResolverContext,
  getSmtpResolverRegistry,
} from "./api/graphql-admin/resolvers/index.js";

export { smtpManifest } from "../app.manifest.js";
export {
  parseSmtpConfiguration,
  type SmtpConfiguration,
  validateSmtpPassword,
} from "./configuration.js";
export { SmtpApp } from "./SmtpApp.js";
export * from "./connections/index.js";

export default defineApp({
  manifest: smtpManifest,
  create: (host) => new SmtpApp(host),
  graphql: {
    admin: {
      handlers: {
        "Query.smtpAppQuery": appGraphQL.handler(async (_parent, _args, context) => {
          assertSmtpAdminAccess(context, "read");
          const resolverContext = createSmtpResolverContext(context);
          const resolver = await getSmtpResolverRegistry(resolverContext).query({});
          return resolver.smtpAppQuery();
        }),
        "Mutation.smtpAppMutation": appGraphQL.handler(async (_parent, _args, context) => {
          assertSmtpAdminAccess(context, "write");
          const resolverContext = createSmtpResolverContext(context);
          const resolver = await getSmtpResolverRegistry(resolverContext).mutation({});
          return resolver.smtpAppMutation();
        }),
        "SmtpConfiguration.__resolveReference": appGraphQL.handler((parent, _args, context) => {
          assertSmtpAdminAccess(context, "read");
          const reference = parent as { id?: unknown };
          if (typeof reference.id !== "string") {
            return null;
          }
          try {
            const id = decodeGlobalIdByType(reference.id, SMTP_CONNECTION_GLOBAL_ID_TYPE);
            const resolverContext = createSmtpResolverContext(context);
            return getSmtpResolverRegistry(resolverContext).smtpConnection(id);
          } catch {
            return null;
          }
        }),
      },
    },
  },
});
