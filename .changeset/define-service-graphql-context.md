---
"zaytra": patch
---

Resolvers of `defineService` services reach the service runtime again: the runtime and the resolver
registry bound to the GraphQL context survive the per-operation context copy of Apollo Server, so
the scaffolded `<service>Query { status }` answers instead of failing with "GraphQL context is not
bound to a service runtime".
