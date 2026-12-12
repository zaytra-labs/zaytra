# Zaytra Services

Modular platform built with NestJS microservices and GraphQL Federation.

## Language

English is the only development language of this repository. Code, identifiers, comments, JSDoc,
string literals, log and error messages, tests, test names, documentation, specifications, plans,
configuration, commit messages and pull requests are written in English. Cyrillic and any other
non-English language are forbidden.

- `yarn lint:language` (`scripts/check-language.mjs`) fails on letters from non-Latin scripts in
  tracked file paths and text files, including `\u` escapes of such letters, and on text files in
  other encodings such as Windows-1251. It runs in CI. The `PR language` workflow runs the same
  check on the title and body of a pull request and on the messages of its commits.
- The only exceptions are listed in `.language-allowlist`: data that is non-English by nature, such
  as native language names in `packages/reference-data` and Unicode round-trip test data. An entry
  is a path and a regular expression; non-Latin letters are allowed only on the lines of that file
  that match it. Add an entry only when the non-English text is the behaviour under test or real
  product data, with a comment that explains why, and keep the expression as narrow as possible.
- Admin UI translations for other locales live in locale packages
  (`packages/admin-locales/<locale>`) and are not added to this repository unless explicitly
  requested. The built-in German catalog `packages/admin-locales/de` is product data and is the only
  non-English locale package in the repository.

## Shared documentation

@specs/docs/AGENTS.md

Project rules, architecture decisions and common patterns live in `@specs/docs/`. Read the documents
relevant to the task before writing an implementation plan or changing code and documentation.

## Executable specifications

The normative specifications of products and services live in `specs/canonical/` and are part of the
source contract. Specifications describe observable behaviour, business rules, invariants and
acceptance scenarios.

Every accepted business rule must be linked to at least one scenario. Short IDs use the format
`BR-<short-id>` for business rules and `SC-<short-id>` for scenarios. Follow `specs/AGENTS.md` when
creating or changing specifications. After any change, run `yarn zaytra specs validate` and
`yarn zaytra specs check-changes --staged`; the pre-commit hook in `.githooks/` and CI run the same
checks. `CLAUDE.md` imports this file.

Customer projects work with specs exactly as this repository does: the same `specs/` layout, rules,
schema, commands and checks. The specs of this repository are delivered in the `zaytra` package and
appear in `specs/system/` of a customer project as read-only platform context (see
`specs/docs/adrs/framework-distribution.md`, section "Specifications").

All normative text, headings, requirement titles and scenarios in canonical specs are written in
English. Scenarios are plain English prose without Gherkin steps.

## Architecture

- **Framework:** NestJS + Fastify
- **API:** GraphQL Federation (Apollo Server + Hive Gateway + Mesh Compose)
- **Database:** PostgreSQL + Drizzle ORM + Knex (apps)
- **Workflows:** DBOS SDK
- **Storage:** S3-compatible (RustFS locally)
- **Cache:** Upstash Redis, cache-manager + Keyv
- **Auth:** better-auth
- **RBAC:** Casbin
- **Validation:** Zod
- **Logging:** Pino
- **Data Loading:** DataLoader

## Services

| Service          | Description                                      |
| ---------------- | ------------------------------------------------ |
| apps             | Application management and configuration         |
| audit            | Change history and audit log                     |
| bootstrap        | Service orchestrator and entrypoint              |
| events           | Event persistence and dispatch                   |
| iam              | Identity and access management                   |
| media            | File storage and media assets                    |
| notifications    | Notification definitions, templates and delivery |
| project          | Project settings and locales                     |
| workflow-control | DBOS workflow control plane                      |

## Development

Use the `yarn zaytra` commands and the scripts of the relevant packages for development (dev, build,
prettier, migrate, codegen, schema, test, e2e, playwright).

## Admin Frontend

The Admin frontend lives in `admin/`.

## Extension registries

Built-in services extend the platform through `contributions` in `runtime-declaration.ts`, and new
`defineService` services through `src/service.ts`, not by editing closed lists: `auditedEvents`,
`globalIdTypes`, `rbac` (resources and role grants), `notificationDefinitions` and
`appCapabilities`. Services and Apps are discovered by structure (`services/<name>/src/runtime.ts`
for Nest, `services/<name>/src/service.ts` for defineService, `apps/<code>/app.manifest.ts`) and are
loaded from the platform manifest `platform.json` written by the build
(`.zaytra/build/platform.json` in the monorepo, `dist/platform.json` in the `zaytra` package) and
from the client project manifest `.zaytra/build/project.json`; an App's code is the name of its
directory. Global ID types are registered through `contributions.globalIdTypes` (or
`registerGlobalIdTypes` for one runtime) with codes from 1000.

New `defineService` services are discovered by `services/<name>/src/`; the CLI generates the entry,
the declaration and `#service`. Built-in services keep their Nest entry; both bootstrap formats are
supported permanently. Migrating built-in services and removing the Nest path are not planned.

## Release notes

For changes to published code, include a user-facing changeset as described in CONTRIBUTING.md. Put
required upgrade steps under `### Upgrade notes` and incompatible behavior under
`### Breaking changes`. Run `yarn changelog:check`. The version workflow owns release manifests and
changelogs. Never run publication from a development checkout.

## Testing

Package and service tests run through their `test` scripts.
