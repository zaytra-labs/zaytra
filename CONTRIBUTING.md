# Contributing to Zaytra

Thank you for your interest in Zaytra. This guide explains how to set up the repository, which rules
a change must follow and how to submit it.

To report a security vulnerability, do not open an issue: follow [SECURITY.md](SECURITY.md).

## Getting started

Follow [Getting started](README.md#getting-started) in the README to install dependencies, start the
local infrastructure and run the platform. You need Node.js 22.12 or later, Yarn 4.10.3 (pinned in
`package.json`, enabled with `corepack enable`) and Docker with Compose.

## Before you change code

- Read the documents relevant to your change in [`specs/docs/`](specs/docs/): architecture
  decisions, patterns and configuration. [`AGENTS.md`](AGENTS.md) summarizes the repository rules.
- Behaviour is defined by the executable specifications in [`specs/canonical/`](specs/canonical/). A
  change in observable behaviour updates the specification in the same pull request. Every business
  rule (`BR-<short-id>`) is linked to at least one scenario (`SC-<short-id>`). Follow
  [`specs/AGENTS.md`](specs/AGENTS.md) when you edit specifications.
- Services extend the platform through the extension registries (`contributions` in the runtime
  declaration or `src/service.ts`), not by editing closed lists in other services.
- For a large change, open an issue first so that the approach can be agreed before you invest in
  it.

## Language

English is the only language of the repository: code, identifiers, comments, string literals, log
and error messages, tests, documentation, commit messages, and pull request titles and descriptions.
`yarn lint:language` checks files in CI, and the `PR language` workflow checks the pull request and
its commits. The only exceptions are listed in `.language-allowlist`.

## Checks

Run the checks that cover your change before you open a pull request:

| Check                             | Command                      |
| --------------------------------- | ---------------------------- |
| Language, formatting and lint     | `yarn lint`                  |
| Fix formatting                    | `yarn format`                |
| Tests of a package or service     | `yarn workspace <name> test` |
| Canonical specifications          | `yarn zaytra specs validate` |
| Build of packages, Apps, services | `yarn zaytra build`          |

The end-to-end suite in [`e2e/`](e2e/README.md) needs Docker and takes a long time. Its snapshots
(`e2e/snapshots/`) are compared byte for byte and are updated only on purpose, after the reason for
the contract change has been checked. Mention every snapshot change in the pull request description.

## Public API and changelog

A change to the public API of the `zaytra` package changes the API reports in `packages/zaytra/api/`
and must come with an entry in [`CHANGELOG.md`](CHANGELOG.md) under `Unreleased`. CI rejects a pull
request that changes the reports without an entry. User-visible changes to `@zaytra/cli` are
recorded there as well.

## Database migrations

Migrations are append-only. Do not edit a migration that has been released; add a new one. Changes
to the DBOS system schema in `packages/dbos` are recorded in the fork's own migration list, not in
the upstream DBOS numbering (see [`packages/dbos/README.md`](packages/dbos/README.md)).

## Commits and pull requests

- Keep a pull request focused on one change and describe what it changes and why.
- Write commit messages in the imperative mood, for example "Add a retention limit to audit events".
- Make sure CI is green. A maintainer reviews the change and merges it.

## License

Zaytra is licensed under the [Apache License 2.0](LICENSE). By submitting a contribution you agree
that it is licensed under the same license, as described in section 5 of the license.
