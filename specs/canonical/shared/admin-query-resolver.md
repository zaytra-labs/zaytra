---
id: "6ce4"
type: shared
title: Shared contract of Admin API query resolvers
owners:
  - service-runtime
related:
  - "[[specs/docs/patterns/admin-aggregate-mutations]]"
  - "[[specs/docs/packages/graphql-resolver/index]]"
  - "[[specs/docs/patterns/dataloader]]"
related_adrs:
  - "[[specs/docs/adrs/admin-graphql]]"
implementation:
  - packages/graphql-resolver/src/decorators/ApolloQuery.ts
  - scripts/admin-graphql-contract.mjs
  - scripts/admin-graphql-contract.json
tags:
  - admin
  - graphql
  - query
  - resolver
---

## Requirements

### BR-3e26 — A query resolver is a thin GraphQL adapter

A query resolver must accept the generated GraphQL arguments and the `ServiceContext` of the current
request, validate transport values, convert the arguments into read API parameters, and return the
GraphQL result or the resolver of the corresponding object type. A resolver must not contain
business rules, manage a transaction, perform domain writes, publish events, implement retries,
idempotency, locks, or queues, execute SQL, or build a Drizzle query.

Admin reads are exposed directly on `Query`. Clients obtain and refresh the platform session through
the OAuth endpoints outside the Admin GraphQL schema.

#### SC-3e26 — Executing a read operation

An administrator passes valid arguments. The resolver performs only the transport conversion,
delegates the read to the designated query layer, and returns the contractual GraphQL result without
changing domain state or causing an external side effect. For example, an OAuth client read can
return registered callback URLs, but only an issuance operation can return a client secret.

### BR-637b — A resolver preserves the request context and tenant

A resolver must use only the passed context of the current request. Any data access must preserve
`organizationId`, `projectId`, the subject, the locale, and the request scope; an identifier from
the input must not replace the tenant boundary. Type-level authorization must be performed by the
shared middleware and policy, and a denial must follow the documented `onDeny` contract.

An organization capacity query must use the organization in the verified context. A request without
an organization cannot select one through a field argument. Billing account and pricing reads
additionally require the verified owner of that organization.

#### SC-637b — Reading an entity of another tenant

An administrator passes a syntactically valid ID of an entity of another project. The query layer
gets the context of the current administrator, the foreign entity is not revealed, and the denial or
absence is represented exactly according to the established contract.

### BR-1328 — A resolver uses generated contracts

Resolver arguments, inputs, results, and signatures must use the GraphQL generator types. Manual
duplicates of the schema contract and manual edits of generated files are not allowed. The resolver
tree must use the service base type and explicit root bindings. A root field must have exactly one
owner and one declared resolver. It must appear directly on `Query` or `Mutation`. Generated
services and apps must use a unique service or resource prefix. The schema must reject domain
wrappers, collisions, missing owners and registrations without a matching SDL field. Client
operations must validate against the schema for the services installed in their deployment.

#### SC-1328 — GraphQL schema change

After the schema changes, the generator updates the types, and the resolver is checked against the
new contract. There is no parallel manual model of arguments or results that could diverge from the
schema. Workspace billing operations validate against the built-in platform schema. Checkout accepts
an optional billing email. Providing that address does not change the organization or owner selected
by the verified workspace context. The mock merchant browser test validates its checkout operation
against the example merchant schema independently of built-in Billing.

### BR-e153 — A Global ID is validated at the transport boundary

Every input entity ID must be decoded through `@zaytra/graphql-global-id` with a check of the
namespace and the expected entity type. A public ID must be encoded with the correct
`GlobalIdEntity`; the raw database identifier must not be returned through the Admin API. A
polymorphic Relay field `node` or `nodes` may return `null` for a corrupted ID or an ID of a type
that the current service does not own only when such nullable semantics are explicitly established
by its own specification; such an ID must not be used to read storage.

#### SC-e153 — ID of an incompatible type

A query expects an ID of one entity type, and an administrator passes a correctly encoded ID of
another type. The resolver rejects the argument before the read is executed and does not execute a
weakened or unfiltered query.

#### SC-g7p4 — Unsupported polymorphic node ID

An administrator passes to a polymorphic Relay field a valid global ID of a type that the service
does not own. If the field's own specification establishes nullable semantics, the result position
is `null`, and the payload is not interpreted as an internal ID of a supported type and is not
passed to the repository.

### BR-6aed — Resolver instances are created through a single registry

Every independent Admin resolver tree must have one registry for the current request, created by
`createResolverRegistry()`. The root binding constructs its field owner with that registry. Nested
objects, connections and results must use the inherited `this.resolvers` factory. A direct
`new Resolver()`, a custom registry or `WeakMap`, manually passing the context, and a direct import
of one resolver class by another are not allowed. Registry definitions must use regular static
imports of resolver classes; dynamic `import()` in the registry is not allowed.

#### SC-6aed — Creating a nested resolver

A field resolver returns a nested object through a stable registry key and props. The new instance
gets the same request context, is created without a direct class import into another resolver's
implementation, and goes through the shared executor and authorization.

### BR-a4f2 — A resolver delegates reads to the data owner

Reading an entity by key must be passed to the loader of the current request, and reading a list or
a search to a typed batch repository API or query API. A resolver must not access the database
connection, the Drizzle schema, or a repository of another bounded context, and must not reproduce
the business logic of the owning service. A computation repeated within one request must be
performed once.

#### SC-a4f2 — Delegating a list read

A resolver receives a filter and pagination arguments, converts them into typed query API
parameters, and returns the result. SQL, cursor computation, and domain filtering run outside the
resolver.

### BR-e5a3 — Reading by key uses the DataLoader of the current request

Reading entities and nested relations that could cause N+1 must use the DataLoader of the current
GraphQL request. A batch result must preserve the order of the input keys and return exactly one
result or `null` per key. The loader cache must not outlive the request or be shared between
tenants.

#### SC-e5a3 — Batch reading of repeated keys

Several fields of one request read overlapping entity IDs. The loader combines the accesses into a
bounded batch, returns results in the original order, uses `null` for a missing entity, and does not
carry the cache over to the next request.

### BR-7685 — Collections are bounded and use a single Relay contract

A cursor connection must declare required context first, followed by `first`, `after`, `last`,
`before`, optional typed `where` and `orderBy`, then any documented special arguments. The only
special argument is `state` on `Query.files`. Client documents must follow the same order. Execution
must use GraphQL argument names independent of order. An explicit positive `first` or `last` within
the collection maximum is required. The server must reject both sizes, a missing size, an opposite
cursor, or a malformed cursor.

A connection must expose `edges`, `pageInfo` and `totalCount` in this order. An edge must expose
`node` before `cursor`. Page info must declare `hasNextPage`, `hasPreviousPage`, `startCursor` and
`endCursor`. The count must cover the entire visible filtered set before pagination. An empty page
must have no edges and null boundaries even if that count is positive.

Every declared filter and order field must affect the result when applied to distinguishing data.
The server must combine trusted access conditions with the complete filter, preserve sort priority,
reject repeated sort keys and use one default for omitted, null and empty ordering. A non-unique
order must end in a unique key. Reverse traversal must retain the logical order. Cursors must be
bound to the source, parent, tenant, visibility scope, effective filters, order and special
parameters. Page size can change. A changed scope requires a new first page. SQL lists must use the
repository Relay builder. Non-table sources must enforce the same contract at their own read
boundary.

#### SC-7685 — Reading a connection page

An administrator passes a valid cursor and page size. The resolver delegates the arguments to the
Relay query and returns stable edges, page info, and the total count; a corrupted cursor or
exceeding the maximum is returned as a contract error.

### BR-fdab — An object resolver loads the entity by minimal identity

An object resolver must accept the minimal stable identity in `$props` and load the entity in
`$preload()` through a DataLoader or a documented batch source. A missing entity must raise
`PreloadNotFoundError`, and `$data` must be non-null. Scalar fields must use the already loaded
data, and nested domain objects must be returned as resolvers with the same context.

#### SC-fdab — Preloading a missing entity

An object resolver receives the decoded ID of a missing entity. `$preload()` reports
`PreloadNotFoundError`, the fields do not read the repository again, and the non-null contract is
not masked with an arbitrary `null`.

### BR-5763 — The resolver cache has an explicit safe scope

`@Cache` may be used only with an explicitly defined key, scope, TTL, and invalidation rules. The
key must include the tenant and all arguments that affect the result. Authorization-dependent data
must not be shared between administrators without a provably safe key and scope.

#### SC-5763 — The same query in different projects

Two administrators run the same query with matching arguments in different projects. The cache
identities differ by tenant scope, and neither administrator gets the result of the other project.

### BR-cd6a — Errors and nullable semantics preserve the GraphQL contract

Transport and contract errors must be returned through the established GraphQL contract.
Infrastructure and unexpected system errors must not be masked as a successful empty result. A
failure to load a nested object belongs to the field that returns it, not to the parent. A missing
nullable relation must return `null`, and an empty non-null list `[]`; a violation of the non-null
contract must not be hidden by a substitute value.

#### SC-cd6a — Query layer error

The query layer reports an unexpected infrastructure error. The resolver does not return an empty
connection or `null` as a successful result, but passes the error through the accepted GraphQL path.

#### SC-cd6b — A nested object cannot be loaded

An object is loaded, and one of its nullable relations reports an infrastructure error. Only that
relation is `null`, with an error at its response path. The other fields of the object are returned.
A relation that does not exist is `null` without an error.

### BR-b7e4 — A Federation resolver preserves data ownership

A Federation entity resolver must be marked with `@SubgraphReference()`, accept the decoded identity
via the reference map, and return a resolver instance rather than the raw data row. Preloading,
DataLoader, tenant isolation, and authorization must be applied the same way as for a local entity.
A subgraph must not copy data or business logic of another owning service.

#### SC-b7e4 — Resolving a Federation reference

The gateway passes a valid entity reference. The subgraph creates a resolver through the registry,
applies preloading within the tenant scope, and returns only the fields belonging to its schema
without directly reading another bounded context.

#### SC-gq31 — Distinct filters and tied sort keys

An administrator selects a subset with equal first sort keys. Traversing forward and then backward
returns the same nodes in the same order, exactly once. An exhausted page has null boundary cursors
and retains the filtered total. A cursor used on a different parent or filter fails. A duplicate
order field or missing size also fails.

### BR-gq32 — Root authorization precedes the field method

Every root field must check its owner's type policy before executing the method, including raw
results. A denial must preserve the configured null or error result without invoking the method. An
allowed field must run once per response key and must preserve validation, scalar, list and nested
result semantics. Root owners must not preload data implicitly. Root mutations must execute serially
in document order.

#### SC-gq32 — Policy denial on an aliased field

A fragment selects an allowed field and a denied field through aliases. The allowed selection uses
the current request context. The denied method never executes, and any error uses the actual
response key. GraphQL propagates null according to the field's declared nullability.

#### SC-gq33 — Distinct aliased writes

A client submits two mutations with different aliases. The first finishes before the second begins.
A helper on either class is absent from both the SDL and the resolver map.
