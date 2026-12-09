---
tags:
  - package
  - graphql
  - subscriptions
  - federation
related:
  - specs/docs/configuration/federation-config
  - specs/docs/patterns/federation
---

# GraphQL subscriptions

The `@zaytra/graphql-subscription-transport` package enables HTTP Callback Protocol support for an
Apollo subgraph. Hive Gateway registers a subscription with a regular HTTP request, and the subgraph
sends events back to the gateway's callback endpoint. A persistent WebSocket connection between the
gateway and each subgraph is not required.

The plugin is attached to all standard GraphQL servers and to `AppGraphQLServerFactory`. Therefore a
service that needs subscriptions only has to declare a subscription field in its SDL and provide a
resolver that returns an `AsyncIterable`.

## SDL

```graphql
type Subscription {
  documentChanged(projectId: ID!): Document!
}
```

A subscription field belongs to a single subgraph and is composed the same way as a query or
mutation. The result type can be a federation entity: Hive Gateway will fetch the fields that belong
to other subgraphs.

## Resolver

```typescript
export const resolvers = {
  Subscription: {
    documentChanged: {
      subscribe: (_parent, { projectId }, context) =>
        context.kernel.documentEvents.subscribe({ projectId }),
    },
  },
};
```

The `subscribe` method must return an `AsyncIterable`. Each iterator value goes through regular
GraphQL execution in the subgraph, after which the plugin sends the result to Hive Gateway as a
`next` message. When the iterator completes, `complete` is sent.

Authorization and tenant context are created by the same context factory used for queries and
mutations. The resolver must apply the same access rules and tenant isolation. The mere fact that a
call came from the gateway must not be treated as user authorization.

## Lifecycle

When a subscription is registered, the package performs the mandatory `check` callback before
responding to the gateway. It then maintains a heartbeat at the interval passed by the gateway,
delivers results, and terminates the iterator if the gateway rejected the callback or stopped the
subscription. When Apollo Server stops, active iterators and heartbeats are cleaned up through a
drain hook.

The gateway uses the passed interval as the deadline for the absence of callback messages. The
shared plugin sends a heartbeat at half of that interval so that network or event loop delay does
not terminate a live subscription at the deadline boundary.

## Gateway

The Admin gateway uses an HTTP callback for all HTTP subgraphs: `HIVE_ADMIN_CALLBACK_URL`, by
default `http://localhost:4001/callback`.

The URL must be reachable from the subgraph processes or containers and must include the callback
path. The configuration passes the transport the full public URL including the path: if `public_url`
contains only the origin, the subgraph will send `check`, `next`, and `complete` past the registered
callback route, after which the gateway will terminate the subscription on heartbeat timeout.
Clients keep connecting to `/graphql` via GraphQL over SSE or `graphql-ws`; the internal callback
transport is independent of the client transport.

## Attaching a non-standard Apollo Server

Standard servers are already configured. A new standalone Apollo Server must add the plugin:

```typescript
import { createHttpCallbackSubscriptionPlugin } from "@zaytra/graphql-subscription-transport";

const apollo = new ApolloServer({
  schema,
  plugins: [createHttpCallbackSubscriptionPlugin()],
});
```

## See also

- [[specs/docs/configuration/federation-config]] — gateway and subgraph configuration
- [[specs/docs/patterns/federation]] — federation SDL and resolver rules
