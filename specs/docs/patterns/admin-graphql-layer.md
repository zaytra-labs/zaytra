# Admin GraphQL layer

## Purpose

This document defines the rules for designing GraphQL operations, query hooks, input mappers, and
folder structure in Admin modules. The goal is to make API integration predictable across all
modules and to let UI components use the generated GraphQL API types directly. Components must use
API-shaped objects from `@/graphql/types`, not view models of API output.

Admin write schemas must follow [[specs/docs/patterns/admin-aggregate-mutations]]: one unified
`operations` update per aggregate root, a complete ban on CAS and optimistic locking from the
database schema and repositories through workflows, API contracts, hooks, and the UI, no separate
CRUD mutations for owned relations, and a separate `<aggregate>Delete` mutation and a durable
workflow for deleting the aggregate root. Exceptions in the form of semantic commands are allowed
only with an explicit justification.

## Operations and workspace boundaries

Use the direct fields in [[specs/docs/adrs/admin-graphql]]. Give each scenario a named
PascalCase operation and a matching `*_QUERY` or `*_MUTATION` constant. Share fragments for
repeated entity projections. Use argument names for page variables unless several independent
lists need separate variables. Declare context first, followed by `first`, `after`, `last`,
`before`, typed `where`, `orderBy` and any special arguments. Use `node` before `cursor` in
edge selections. Supply one positive size, keep filters and order across pages and discard the
cursor when either changes.

Use stable entity IDs for normalization. Keep parent identity, all filters, ordering and special
arguments in the page identity. Clear the previous workspace before rendering a different tenant
or subject. An old refresh response cannot install a token in a new session. A draft preview uses
an uncached query. Request secrets only in issuance scenarios and exclude them from stored state.

## Module structure

Every feature module that interacts with GraphQL must use the same structure:

```text
src/domains/<domain>/<module>/
  graphql/
    fragments.ts
    queries.ts
    mutations.ts
    operation-types.ts
    index.ts
  hooks/
    use-<entity-list>.ts
    use-<entity>.ts
    use-create-<entity>.ts
    use-update-<entity>.ts
    use-delete-<entity>.ts
    index.ts
  mappers/
    <entity>-input.mapper.ts
    <entity>-errors.mapper.ts
    <entity>-form.mapper.ts
    index.ts
  page/
  modals/
  components/
```

For modules that currently use the domain's shared GraphQL folder, it may temporarily remain a
compatibility barrel file for GraphQL operation documents only. New operations of a specific module
must live in that module's folder. For example, document operations are placed in
`src/domains/workspace/documents/graphql`, and `src/domains/workspace/graphql` may re-export them
during the migration.

Re-exporting generated GraphQL API types through module or component barrel files,
`graphql/index.ts`, `operation-types.ts`, or feature-local `types.ts` files is not allowed.
Generated API types should be imported directly from `@/graphql/types` at the point of use. This
keeps the generated schema contract visible, rules out stale type aliases, and prevents feature
modules from becoming secondary sources of types.

## File responsibilities

`graphql/fragments.ts`

- Contains only GraphQL fragments.
- Fragment names must reflect the API type and purpose: `DocumentBasicFields`,
  `DocumentListItemFields`, `DocumentDetailsFields`.
- Each fragment must focus on a single UI scenario. Do not create one large fragment for all
  screens.
- Shared fragments may be imported only for stable shared API types, such as `UserErrorFields`,
  `PageInfoFields`, or `FileFields`.

`graphql/queries.ts`

- Contains only read operations.
- Operation constants have uppercase names ending in `_QUERY`, for example `DOCUMENTS_QUERY`.
- GraphQL operation names use PascalCase, for example `Documents` and `DocumentDetails`.
- Query variables must mirror the API's pagination and filters rather than introduce separate names
  for the UI.

`graphql/mutations.ts`

- Contains only write operations.
- Operation constants have uppercase names ending in `_MUTATION`, for example
  `DOCUMENT_CREATE_MUTATION`.
- Every mutation must request `userErrors { ...UserErrorFields }`.
- Mutations must return enough data to update the current UI and cache, but not full detailed data
  unless the interface needs it immediately.

`graphql/operation-types.ts`

- Contains TypeScript types for operation responses and variables when operation codegen is not
  enabled.
- Types must be built from the generated schema types in `@/graphql/types`.
- Re-exporting generated schema types is not allowed. Consumers import API types directly from
  `@/graphql/types`.
- Components must not declare ad hoc GraphQL response types.
- Component props must directly use generated API entity types, for example `ApiDocument`,
  `ApiVersion`, and `ApiDocumentConnection`.

`hooks/`

- Contains one hook per user scenario.
- Hooks own the Apollo `useQuery` and `useMutation` calls.
- Components call hooks and receive unwrapped generated API data, loading state, API user errors,
  and unexpected runtime errors.
- Hooks may unwrap the root field into stable return fields, but must not transform API
  output into separate UI view models.
- Hooks must not expose raw nested GraphQL operation payload paths, for example
  `data.documentCreate`.

`mappers/`

- Converts UI form or editor state into API input and maps API user errors to form fields.
- Does not convert API output into view models.
- Does not create mock-to-API or API-to-UI adapters for component props.
- GraphQL calls are not allowed in mappers.

## Hook contracts

Query hooks return:

```ts
interface UseEntityListReturn<TItem> {
  items: TItem[];
  totalCount: number;
  pageInfo: ApiPageInfo | null;
  loading: boolean;
  error: Error | null;
  refetch: () => void;
}
```

`TItem` must be a generated API type from `@/graphql/types` or a type derived directly from the
generated operation data. It must not be a separate view model of API output.

Mutation hooks return:

```ts
interface UseEntityMutationReturn<TInput, TResult> {
  mutate: (input: TInput) => Promise<{
    data: TResult | null;
    userErrors: ApiGenericUserError[];
  }>;
  loading: boolean;
  error: Error | null;
  reset: () => void;
}
```

Module hooks may provide domain-specific method names, for example `createDocument`, but the result
shape must stay consistent.

## Error handling

- API validation errors and business errors come from `userErrors` and must be returned to the
  component.
- Network errors, GraphQL transport errors, and unexpected runtime errors are exposed as `error`.
- Form components map `userErrors.field` to form fields through a mapper or helper, not through
  repeated inline logic.
- Components may show notifications, but hooks define how API errors are normalized.

## Data transformation rules

- Generated API types in `@/graphql/types` are the source of truth for API contracts.
- For data from the API, components must accept generated API types directly.
- Local UI models are allowed only for state that is not an API response object: form values, editor
  rows, a draft, or a modal's input state. Such models should be named by their UI purpose, for
  example `CreateDocumentFormValues` or `VersionEditorRow`.
- Do not introduce API output view models such as `DocumentListItem` or `DocumentDetailsView` for
  screens that work through GraphQL.
- Do not keep fields that exist only in mock data in the contracts of components that work with the
  API.
- API date and time scalars are strings. Convert or format them at the display boundary.
- Nested values, media, and related entity fields must match their actual location in the API. Do
  not lift them into new flat component props objects.
- Display helpers may return primitives or nested API values, but must not create new objects that
  become component props contracts.

## Cache and refetch rules

- By default, after a mutation Apollo refetches the screens' active named queries via
  `getRefetchQueries(client)` from `admin/src/graphql/refetch-queries.ts`. The list is collected
  when the mutation result is received, through the public `client.getObservableQueries("active")`.
- The automatic list excludes shared context (`CurrentUser`, `CurrentProject`, `Organization`,
  `OrganizationBasic`) and draft previews. The account API owns session management.
- Skip automatic refetch when data is missing or a GraphQL error occurs. Hooks handle domain errors.
- After a project slug change the old URL is no longer valid for requests. Skip automatic refetch
  until the editor replaces the page with the new project URL. Display name changes keep the normal
  refetch.
- The AI assistant queries `AgentSessions`, `AgentSession`, `AgentOperationRevisions`, and
  `AgentOperationRevision` are excluded from the automatic refetch: changes to regular screens must
  not re-request the assistant state. Their own queries and explicit refresh keep working
  independently.
- Mutation hooks, including configuration editors, use the shared automatic refetch without a local
  `refetchQueries`: that parameter replaces the shared list, and an empty array disables it. The
  excluded profile, session, and organization queries are refreshed with a separate
  `client.refetchQueries` after a successful save, without replacing the automatic list.
- Cache updates are the responsibility of hooks, not components.
- A mutation hook must define how affected screens are updated: `cache.modify`, `refetchQueries`, or
  an explicit callback from the caller.
- During the first integration, use `refetchQueries` if the cache shape is not stable yet.
- Use `cache.modify` only after the corresponding list query and pagination policy have stabilized.

## Mock data rules

- Mock data is allowed only as temporary data for UI development or fixtures.
- Hooks intended to work with the API must not import data from `@/mocks`.
- API mock data must use the generated API shapes from `@/graphql/types`.
- When replacing mock data, first align it with the generated API contracts, then update components
  to read API fields directly.
- Do not add API output mappers to legacy mock models or UI models.

## Target structure of the documents module

The documents module must end up with the following structure:

```text
src/domains/workspace/documents/
  graphql/
    fragments.ts
    queries.ts
    mutations.ts
    operation-types.ts
    index.ts
  hooks/
    use-documents.ts
    use-document.ts
    use-create-document.ts
    index.ts
  mappers/
    document-create.mapper.ts
    document-errors.mapper.ts
    index.ts
  modals/create-document-modal/
    create-document-modal.tsx
    schema.ts
    types.ts
    general-section.tsx
    media-section.tsx
    versions-section.tsx
```

## Document creation rules

- `CreateDocumentModal` is responsible only for form state and UI behavior.
- `useCreateDocument` is responsible for the `documentCreate` mutation, loading and error state, and
  the cache update or refetch.
- `document-create.mapper.ts` converts `CreateDocumentFormValues` into `ApiDocumentCreateInput`.
- Document media must be uploaded through the media module before `documentCreate` is called. The
  document mutation receives `mediaFileIds`.
- The document status is not sent until the API adds it to `DocumentCreateInput`; draft behavior
  must rely on the API defaults.
