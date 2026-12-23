import { appGraphQL, defineApp } from "@zaytra/app-sdk";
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
        "Query.smtpProviderPresets": appGraphQL.handler(async (_parent, _args, context) => {
          assertSmtpAdminAccess(context, "read");
          const resolver = await getSmtpResolverRegistry(createSmtpResolverContext(context)).query(
            {},
          );
          return resolver.smtpProviderPresets();
        }),
        "Query.smtpConfigurations": appGraphQL.handler(async (_parent, args, context) => {
          assertSmtpAdminAccess(context, "read");
          const resolver = await getSmtpResolverRegistry(createSmtpResolverContext(context)).query(
            {},
          );
          return resolver.smtpConfigurations(
            args as Parameters<typeof resolver.smtpConfigurations>[0],
          );
        }),
        "Query.smtpConfiguration": appGraphQL.handler(async (_parent, args, context) => {
          assertSmtpAdminAccess(context, "read");
          const resolver = await getSmtpResolverRegistry(createSmtpResolverContext(context)).query(
            {},
          );
          return resolver.smtpConfiguration(
            args as Parameters<typeof resolver.smtpConfiguration>[0],
          );
        }),
        "Mutation.smtpConfigurationCreate": appGraphQL.handler(async (_parent, args, context) => {
          assertSmtpAdminAccess(context, "write");
          const resolver = await getSmtpResolverRegistry(
            createSmtpResolverContext(context),
          ).mutation({});
          return resolver.smtpConfigurationCreate(
            args as Parameters<typeof resolver.smtpConfigurationCreate>[0],
          );
        }),
        "Mutation.smtpConfigurationUpdate": appGraphQL.handler(async (_parent, args, context) => {
          assertSmtpAdminAccess(context, "write");
          const resolver = await getSmtpResolverRegistry(
            createSmtpResolverContext(context),
          ).mutation({});
          return resolver.smtpConfigurationUpdate(
            args as Parameters<typeof resolver.smtpConfigurationUpdate>[0],
          );
        }),
        "Mutation.smtpConfigurationDelete": appGraphQL.handler(async (_parent, args, context) => {
          assertSmtpAdminAccess(context, "write");
          const resolver = await getSmtpResolverRegistry(
            createSmtpResolverContext(context),
          ).mutation({});
          return resolver.smtpConfigurationDelete(
            args as Parameters<typeof resolver.smtpConfigurationDelete>[0],
          );
        }),
        "SmtpConfiguration.__resolveReference": appGraphQL.handler(
          async (parent, _args, context) => {
            assertSmtpAdminAccess(context, "read");
            const reference = parent as { id?: unknown };
            if (typeof reference.id !== "string") {
              return null;
            }
            const registry = getSmtpResolverRegistry(createSmtpResolverContext(context));
            const query = await registry.query({});
            return query.smtpConfiguration({ id: reference.id });
          },
        ),
      },
    },
  },
});
