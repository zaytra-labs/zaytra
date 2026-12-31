<div align="center">

# Zaytra

**The open-source SaaS backend built for coding agents.**<br> A multi-tenant core with auth, roles,
audit and durable workflows, plus a fixed structure and executable specs that keep agent-written
code inside the rules.

[![CI](https://github.com/zaytra-labs/zaytra/actions/workflows/ci.yml/badge.svg)](https://github.com/zaytra-labs/zaytra/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/zaytra/beta?label=npm)](https://www.npmjs.com/package/zaytra)
[![npm downloads](https://img.shields.io/npm/dm/zaytra)](https://www.npmjs.com/package/zaytra)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![Follow on X](https://img.shields.io/badge/follow-%40getzaytra-black?logo=x)](https://x.com/getzaytra)
[![GitHub stars](https://img.shields.io/github/stars/zaytra-labs/zaytra?style=social)](https://github.com/zaytra-labs/zaytra)

[Quickstart](https://zaytra.com/docs/start/quickstart) · [Docs](https://zaytra.com/docs) ·
[Website](https://zaytra.com) · [Changelog](CHANGELOG.md) · [X](https://x.com/getzaytra)

</div>

## About

Every SaaS needs sign-in, organizations, roles, an audit trail, email, file uploads, background jobs
and an admin panel before the first customer arrives. A coding agent can write features fast, but it
will not reliably get tenancy, permissions and failure handling right on its own.

Zaytra provides those services behind the Admin GraphQL API, with an extensible admin panel. Your
agent adds your services next to them, and the platform enforces the rules your code cannot skip.

## Features

- **Identity and access** with organizations, projects, roles and invitations. Embed sign-in in your
  product with [@zaytra/auth](packages/auth/README.md) and the
  [Next.js example](examples/auth-nextjs/). Platform accounts support authenticator apps and backup
  codes.
- **Operations** with technical profiles, usage limits, feature gates and a separate operator
  console.
- **[Organization billing](services/billing/README.md)** with subscriptions and credit packs.
  Payments stay off until you configure Stripe or Paddle.
- **Permissions**: role-based access control checked before your code runs; every service declares
  its own resources.
- **Multi-tenancy**: isolated organizations and projects in one installation.
- **Audit** with changes to tracked records and a separate platform security journal.
- **Durable workflows** resume from checkpoints when the same executor slot restarts with the same
  application version. See [workflow recovery](deploy/framework/RECOVERY.md#interrupted-executors).
- **Events, notifications, media**: reliable domain events, email and SMS templates, S3-compatible
  file storage.
- **Apps**: integrations such as payments, email or CRM plug in as Apps, not patches to the core.
- **Admin panel**: built in and extensible with your own pages.
- **Agent-ready**: a fixed project structure, a CLI that scaffolds typed services and rejects code
  that breaks the contract, and business rules with acceptance scenarios that serve as the agent's
  context. Works with Claude Code, Cursor and any agent that reads a repository.
- **Postgres to microservices**: start as one process on one database, split services later by
  changing configuration, not code. Self-hosted, no vendor cloud.

## Quickstart

Use Node.js 24.x from 24.11.0, npm 11 and Docker with Compose. Node.js 22.x from 22.23.5 and Node.js
26 or newer are also supported. Compose starts PostgreSQL 18 and the local services. See the
[installation guide](https://zaytra.com/docs/start/installation/) for Yarn and pnpm.

```bash
npx zaytra@beta create my-saas
cd my-saas
docker compose up -d
npx zaytra db migrate
npx zaytra build
npx zaytra dev
```

Leave the backend running. Open a second terminal in `my-saas` and start the GraphQL gateway and
admin panel.

```bash
ZAYTRA_MODE=edge npx zaytra-runtime
```

Open [localhost:8080](http://localhost:8080), register, complete your profile and create an
organization and a project. Keep the generated `.env` and `.env.admin` private.

Moving from an earlier beta requires fresh workflow storage. Read the [upgrade guide](UPGRADING.md) before
connecting to an existing database.

See the [full quickstart](https://zaytra.com/docs/start/quickstart/) to add your first service.

## Coding agents

New projects include `AGENTS.md` and `CLAUDE.md`. Run `npx zaytra specs sync` after upgrading to
refresh `specs/system/`. Give your agent the [documentation index](https://zaytra.com/llms.txt) or
the [full text](https://zaytra.com/llms-full.txt).

## Documentation

- [Introduction](https://zaytra.com/docs)
- [Add a service](https://zaytra.com/docs/services/add-a-service)
- [Platform services](https://zaytra.com/docs/platform/identity)
- [Apps](https://zaytra.com/docs/apps)
- [Deploy](https://zaytra.com/docs/deploy/local)

## SOC 2 readiness

Zaytra provides technical controls that support your SOC 2 program. It is not a SOC 2 report or
certification.

- [x] Authenticator-based MFA, enforceable for Admin and Ops
- [x] Role-based access with live revocation
- [x] Temporary operator access with a purpose, an approver and a recent sign-in
- [x] Append-only security audit journal
- [x] Tooling for immutable audit export and reconciliation
- [x] Least-privilege secrets per process
- [x] [Key rotation guide](deploy/framework/KEY_ROTATION.md)
- [x] [Security alerts](deploy/observability/SECURITY_RUNBOOK.md) and a
      [recovery runbook](deploy/framework/RECOVERY.md)
- [ ] Release provenance and SBOM for every published package

Your organization still operates the controls: approvals, access reviews, incident response,
recovery rehearsals and the audit itself.

## Status

Zaytra is in public beta. APIs and storage requirements may change between releases. Review the
[changelog](CHANGELOG.md) and [upgrade guide](UPGRADING.md) before updating.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the development setup. Report
security issues as described in [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE)
