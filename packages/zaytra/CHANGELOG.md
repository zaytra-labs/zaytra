# zaytra

## 0.1.0-beta.7

### Upgrade notes

- Add `.claude/skills/zaytra-*/` and `.claude/skills/.zaytra-skills.json` to `.gitignore` and run
  `npm install` (or `npx zaytra skills sync`) to get the skills in an existing project.

### Added

- The `zaytra` package delivers agent skills for coding agents in `dist/skills/`: `zaytra-saas-app`,
  `zaytra-service`, `zaytra-admin-module`, `zaytra-public-http`, `zaytra-notifications` and
  `zaytra-smoke-testing`. The new `zaytra skills sync` command writes them into `.claude/skills/` of a
  customer project and records what it wrote in `.claude/skills/.zaytra-skills.json`. It replaces or
  removes only recorded files, so the project's own skills are never changed; a project file at a
  delivered path is kept and reported as a conflict. The `postinstall` script (`zaytra setup`) runs
  it, so every install or upgrade, including the one in `zaytra create`, brings the skills of the
  installed version.

## 0.1.0-beta.6

### Improved

- Release notes now group changes by category and put upgrade instructions first. The root changelog
  covers both packages and links to their individual releases.

## 0.1.0-beta.5

### Patch Changes

- 8ba5ce1: Both npm packages link to zaytra.com and explain how to start the backend, GraphQL
  gateway and admin panel.
- Updated dependencies [8ba5ce1]
  - @zaytra/cli@0.1.0-beta.5

## 0.1.0-beta.4

### Patch Changes

- 9781b1b: Audit accepts envelopes whose aggregate, operation targets and application subjects have
  Global ID types of Apps and project services, and envelopes without operations.
  `aggregateMutationAudit()` validates the envelope with the schema Audit applies and throws on an
  invalid one, so a mutation no longer reports success while Audit rejects its event later.
  `isGlobalIdType()` from `zaytra/graphql` tells whether a type is a platform type or was registered
  in the process.

  A service declares its Global ID types in `contributions.globalIdTypes`; every runtime registers
  them before modules load, so Audit in another runtime reads the history of their aggregates.

  An identity type that is not a registered Global ID type is rejected by the builder and by Audit,
  so a misspelled type cannot be stored and break reading the history.

  Two services that declare the same Global ID type stop the runtime at startup, and an invalid or
  taken code names the service. The audit history stays readable when a type is no longer
  registered: it returns the stored ID as it is instead of failing the whole page.

  The producer rejects a `VISIBLE` audit value of `undefined` before JSON serialization drops the
  field. An explicit `null` survives delivery.

- 9781b1b: Notification templates escape values as HTML only in the HTML body of an email. The
  subject, the plain-text part and SMS text contain values as they are, so links with query
  parameters work in the plain-text part, and the plain-text part generated from HTML decodes every
  entity.
- 9781b1b: `ServiceWorkflow` and `ServiceAggregateUpdateWorkflow` expose `this.config`, like the
  other base classes of a service. The generated `#service` types `this.config` from the `config`
  schema of the service.
- 9781b1b: The built-in SMTP App uses the platform Global ID type `SmtpConnection` (code 31) instead
  of code 1100, so every code from 1000 is free for project services and Apps.

  Clients upgrading from beta.3 must refresh previously issued SMTP connection IDs.

- Updated dependencies [9781b1b]
- Updated dependencies [9781b1b]
- Updated dependencies [9781b1b]
  - @zaytra/cli@0.1.0-beta.4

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
