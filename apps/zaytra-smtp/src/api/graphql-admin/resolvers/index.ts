import { bindResolverRegistry } from "@zaytra/graphql-resolver";
import { getSmtpResolverRegistry } from "./ResolverRegistry.js";
import { SmtpType } from "./SmtpType.js";

bindResolverRegistry(SmtpType, getSmtpResolverRegistry);

export * from "./context.js";
export * from "./ResolverRegistry.js";
export * from "./SmtpType.js";
export * from "./SmtpConnectionResolver.js";
export * from "./SmtpConfigurationConnectionResolver.js";
export * from "./connection/BaseConnectionResolver.js";
export * from "./QueryResolver.js";
export * from "./MutationResolver.js";
