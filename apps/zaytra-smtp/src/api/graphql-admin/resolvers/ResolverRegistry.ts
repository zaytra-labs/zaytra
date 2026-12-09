import { MutationResolver, SmtpAppMutationResolver } from "./MutationResolver.js";
import { QueryResolver, SmtpAppQueryResolver } from "./QueryResolver.js";
import { SmtpConfigurationConnectionResolver } from "./SmtpConfigurationConnectionResolver.js";
import { SmtpConnectionResolver } from "./SmtpConnectionResolver.js";
import { createResolverRegistry } from "@zaytra/graphql-resolver";
import type { SmtpResolverContext } from "./context.js";

export const getSmtpResolverRegistry = createResolverRegistry<SmtpResolverContext>()({
  query: QueryResolver,
  smtpAppQuery: SmtpAppQueryResolver,
  mutation: MutationResolver,
  smtpAppMutation: SmtpAppMutationResolver,
  smtpConfigurationConnection: SmtpConfigurationConnectionResolver,
  smtpConnection: SmtpConnectionResolver,
});

export type SmtpResolverRegistry = ReturnType<typeof getSmtpResolverRegistry>;
