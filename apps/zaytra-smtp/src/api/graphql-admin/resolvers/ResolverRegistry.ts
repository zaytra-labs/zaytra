import { MutationResolver } from "./MutationResolver.js";
import { QueryResolver } from "./QueryResolver.js";
import { SmtpConfigurationConnectionResolver } from "./SmtpConfigurationConnectionResolver.js";
import { SmtpConnectionResolver } from "./SmtpConnectionResolver.js";
import { createResolverRegistry } from "@zaytra/graphql-resolver";
import type { SmtpResolverContext } from "./context.js";

export const getSmtpResolverRegistry = createResolverRegistry<SmtpResolverContext>()({
  query: QueryResolver,
  mutation: MutationResolver,
  smtpConfigurationConnection: SmtpConfigurationConnectionResolver,
  smtpConnection: SmtpConnectionResolver,
});

export type SmtpResolverRegistry = ReturnType<typeof getSmtpResolverRegistry>;
