# zaytra

## 0.1.0-beta.3

### Patch Changes

- 5046e7c: The admin panel opens a project from the organization page on its general settings page
  instead of a removed dashboard route that answered 404, and the country and language pickers of
  the new project wizard search by name.
- 5046e7c: Resolvers of `defineService` services reach the service runtime again: the runtime and
  the resolver registry bound to the GraphQL context survive the per-operation context copy of
  Apollo Server, so the scaffolded `<service>Query { status }` answers instead of failing with
  "GraphQL context is not bound to a service runtime".
- 5046e7c: Releases move the `latest` dist-tag to a new prerelease while the package has no stable
  version, so `npx zaytra create` and `npm install zaytra` install the current beta instead of the
  first one.
- 5046e7c: Workflow history retention waits for DBOS to create its system schema: the first start on
  a fresh database no longer logs `relation "dbos.history_gc_state" does not exist`.
- Updated dependencies [5046e7c]
- Updated dependencies [5046e7c]
  - @zaytra/cli@0.1.0-beta.3

## 0.1.0-beta.2

### Minor Changes

- 5b32c8e: The package delivers the platform specs in `dist/specs/`: the spec rules and schema,
  every canonical spec of the platform and the platform documents marked `distribution: public`.
  `zaytra specs sync` writes them into a customer project. Links to platform documents that are not
  delivered are removed from the delivered copies, so every link resolves inside `specs/system/`.

### Patch Changes

- 5b32c8e: The admin gateway starts with project services built on `defineService`: it reads RBAC
  contributions from the generated declaration and from an explicit `defineService` export, not only
  from the Nest `runtimeDeclaration`.
- 5b32c8e: The admin panel renders again from the installed package: server chunks require
  `graphql`, `import-in-the-middle` and `require-in-the-middle` by their package names instead of
  the hashed Turbopack aliases whose `.next/node_modules` links `npm pack` dropped. The shell no
  longer contains absolute paths of the build machine.
- 5b32c8e: `zaytra-runtime` reads `.env` from the current directory, as bootstrap does; variables
  already set in the environment take precedence.
- 5b32c8e: `zaytra` is versioned independently of `@zaytra/cli` and depends on the exact CLI version
  it works with. The `zaytra` bin tells the CLI which `zaytra` manifest it runs from, so
  `npx zaytra create` writes that version.
- 5b32c8e: The package manifest declares `repository`, `homepage` and `bugs`.
- Updated dependencies [5b32c8e]
- Updated dependencies [5b32c8e]
- Updated dependencies [5b32c8e]
- Updated dependencies [5b32c8e]
- Updated dependencies [5b32c8e]
- Updated dependencies [5b32c8e]
  - @zaytra/cli@0.1.0-beta.2
