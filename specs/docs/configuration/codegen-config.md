---
tags:
  - architecture
  - configuration
  - graphql
related:
  - specs/docs/architecture/overview
  - specs/docs/configuration/federation-config
  - specs/docs/configuration/build-config
---

# GraphQL Codegen configuration

## Purpose

`zaytra codegen` generates TypeScript resolver types and Zod input schemas for every service and App
with an Admin subgraph. There is a single configuration for all units, and it is defined by the CLI
(`packages/cli/src/scripts/codegen.ts`); a unit has no `codegen.ts` of its own. Core imports in the
generated code use `@zaytra/*` in the framework monorepo and `zaytra/*` in a customer project (for
example, `zaytra/reference-data` and `zaytra/app-sdk`); `zod` is a peer dependency of the `zaytra`
package.

## Unit structure

```
src/api/graphql-admin/
  schema/**/*.graphql            # unit SDL; the directory's presence means an Admin subgraph
  schema/__generated__/filters.graphql   # written by zaytra codegen from filters.codegen.ts
  filters.codegen.ts             # optional: filter and sort descriptions
  generated/types.ts             # written by zaytra codegen
  generated/schemas.ts           # written by zaytra codegen
src/context/types.ts             # the service's ServiceContext
```

## Schema sources

Codegen merges the shared SDL and the unit SDL:

- `packages/graphql-admin-foundation/graphql/foundation.graphql` — scalars (`BigInt`, `DateTime`,
  `CalendarDate`, `LocalDateTime`, `Decimal`, `Email`, `JSON`, `URL`), `Node`, `UserError`,
  `PageInfo`;
- `packages/reference-data/graphql/*.graphql` — reference enums (`LocaleCode`);
- the unit's `src/api/graphql-admin/schema/**/*.graphql`, including `__generated__/filters.graphql`.

A unit does not declare shared SDL definitions itself: declaring them again breaks the schema build.

For the new `defineService` format, the CLI first generates the declaration and the `#service`
facade; the resolver context is imported as `ServiceContext` from `#service`. The literal list
`graphql.admin.externalSdl` in `src/service.ts` adds external SDL files (paths relative to `src/`).
The asset build and the freshness check use the same list. In `dev`/watch, `build` and `test` of new
services, codegen runs before the generated types are used.

## Temporal values

Inputs and resolver results for `DateTime`, `CalendarDate` and `LocalDateTime` are strings. The
shared scalar resolvers and generated Zod schemas normalize inputs before use. A second resolver for
one of these scalars fails schema construction. Return the canonical string from the repository. A
JavaScript `Date` or a UTC result with only three fractional digits fails `DateTime` serialization.

Filter generation maps zoned timestamps to `DateTimeFilter`, calendar dates to `CalendarDateFilter`
and unzoned timestamps to `LocalDateTimeFilter`. Set `fieldTypes` explicitly if a computed field
lacks column metadata. Re-run `zaytra codegen` and `zaytra schema build` and regenerate client
operations after changing the mapping. See [[specs/docs/packages/drizzle-query/dates-and-times]].

## Filters

`filters.codegen.ts` default-exports a list of descriptions via `defineGraphQLFilters` from
`@zaytra/drizzle-query` (`zaytra/drizzle` in a customer project):

```typescript
import { defineGraphQLFilters } from "@zaytra/drizzle-query";
import { appRelayQuery } from "../../repositories/app/AppRepository.js";

export default defineGraphQLFilters([
  {
    name: "App",
    query: appRelayQuery,
    options: { excludeFields: ["projectId"], fieldTypes: { updatedAt: "DateTime" } },
  },
]);
```

From it the CLI writes `schema/__generated__/filters.graphql`: base operators (`StringFilter` and
others, `SortDirection`) and `<Name>WhereInput`, `<Name>OrderField`, `<Name>OrderByInput` for each
entity. The result is deterministic, so running it again does not change the file.

## Generated files

### types.ts

Plugins `typescript` and `typescript-resolvers`, `federation: true`, `useIndexSignature: true`,
`avoidOptionals.field: true`.

- `contextType`: for a service — `src/context/types.ts#ServiceContext`, for an App —
  `@zaytra/app-sdk#AppGraphQLHandlerContext`;
- `scalars`: shared SDL scalars map to `string` (`JSON` — to `Record<string, unknown>`), `Upload` —
  to `Promise<FileUpload>` from `graphql-upload-minimal`, the unit's own scalars — to `string`;
- `enumValues`: `LocaleCode` is taken from `@zaytra/reference-data`.
- `useTypeImports: true`: type imports are written as `import type` because `zaytra/tsconfig`
  enables `verbatimModuleSyntax`; the import of external enums (`LocaleCode`) stays a regular
  import, because `schemas.ts` uses the enum object. `schemas.ts` imports `types.ts` as the
  namespace `types`.

### schemas.ts

Plugin `graphql-codegen-typescript-validation-schema` (`schema: "zod"`). The `@constraint` directive
turns into `min`, `max` and `regex`; scalars get Zod schemas consistent with `types.ts`.

## How it works

1. The developer changes `.graphql` or `filters.codegen.ts`.
2. Runs `yarn zaytra codegen` (or `-s <name>` for a single unit).
3. The CLI writes `filters.graphql`, then `types.ts` and `schemas.ts`.
4. Resolvers import the generated types from `src/api/graphql-admin/generated/`.

## Where it is used

**During development** — types are regenerated after a schema change.

**During the build** — types must be generated before type-check.

**At runtime** — Zod schemas validate mutation input.

## See also

- [[specs/docs/configuration/build-config]] — build and unit assets
- [[specs/docs/configuration/federation-config]] — subgraph export and composition
- [[specs/docs/patterns/federation]] — federation architecture
