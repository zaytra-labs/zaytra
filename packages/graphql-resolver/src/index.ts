// Base type (use Type.load() and Type.loadMany() static methods)
export { BaseType } from "./baseType.js";
export { bindResolverRegistry } from "./construction.js";

// Request-scoped resolver registry
export {
  createDynamicResolverLoader,
  createResolverRegistry,
  type ResolverDefinitions,
  type ResolverRegistry,
  type ResolverRegistryAccessor,
} from "./registry.js";

// Executor
export { Executor, createExecutor, ResolverError } from "./executor.js";
export { PreloadNotFoundError } from "./preloadFailure.js";

// Decorators
export { Raw } from "./decorators/Raw.js";
export { ApolloQuery, ApolloMutation } from "./decorators/ApolloQuery.js";
export { SubgraphReference } from "./decorators/SubgraphReference.js";
export { ZodResolver, type UserError } from "./decorators/ValidateInput.js";

// GraphQL utils
export {
  createApolloFieldResolver,
  executeGraphql,
  parseGraphqlInfo,
} from "./utils/graphqlArgsParser.js";

// Authorization middleware (re-exported for convenience)
export {
  TypePolicy,
  TypeAuthorizationConfigurationError,
  TypeAuthorizationError,
  createAuthorizationMiddleware,
  authorizationMiddleware,
  type TypePolicyOptions,
  type AuthorizeParams,
  type BrokerAuthorizeParams,
  type Authorizer,
  type AuthProvider,
  type Authorizable,
  type AuthorizationMiddlewareOptions,
} from "./middleware/authorization/index.js";

// Types
export type {
  TypeClass,
  TypeContext,
  TypeInstance,
  ResolverMethod,
  TypeResult,
  TypeValue,
  ResolverKeys,
  ArgsForField,
  QueryArgs,
  ExecutorOptions,
  // Middleware
  Middleware,
  MiddlewareStack,
  MiddlewareContext,
  AfterCreateContext,
  AfterLoadContext,
  MiddlewareResult,
} from "./types.js";

export { Cached } from "./decorators/Cached.js";
export { createCachedLoader } from "./createCachedLoader.js";

export { createConnectionLoader } from "./createConnectionLoader.js";
