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

Zaytra is that foundation, finished. It is a set of services behind one GraphQL API with an admin
panel on top. Your agent adds your services next to them, and the platform enforces the rules your
code cannot skip.

## Features

- **Identity and access**: organizations, members, invitations, roles; sign-in with password, email
  or phone codes and social login; OAuth and JWT tokens.
- **Permissions**: role-based access control checked before your code runs; every service declares
  its own resources.
- **Multi-tenancy**: isolated organizations and projects in one installation.
- **Audit**: who changed what and when, for every record.
- **Durable workflows**: background work resumes from saved checkpoints after a restart.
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

Use Node.js 22.18+ and Docker with Compose. Compose starts PostgreSQL 18 and the local services. Use
npm 11, Yarn or pnpm. With npm 10, follow the
[installation guide](https://zaytra.com/docs/start/installation/) to avoid missing dependencies.

```bash
npx zaytra create my-saas
cd my-saas
docker compose up -d
npx zaytra db migrate
npx zaytra dev
```

Leave the backend running. Open a second terminal in `my-saas` and start the GraphQL gateway and
admin panel.

```bash
ZAYTRA_MODE=edge npx zaytra-runtime
```

Open [localhost:8080](http://localhost:8080), create an account and select a project.

See the [full quickstart](https://zaytra.com/docs/start/quickstart/) to add your first service.

## Coding agents

New projects include `AGENTS.md` and `CLAUDE.md`. Give your agent the
[documentation index](https://zaytra.com/llms.txt) or the
[full text](https://zaytra.com/llms-full.txt).

## Documentation

- [Introduction](https://zaytra.com/docs)
- [Add a service](https://zaytra.com/docs/services/add-a-service)
- [Platform services](https://zaytra.com/docs/platform/identity)
- [Apps](https://zaytra.com/docs/apps)
- [Deploy](https://zaytra.com/docs/deploy/local)

## Status

Zaytra is in public beta. APIs may change between releases; every public API change is listed in the
[changelog](CHANGELOG.md).

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the development setup. Report
security issues as described in [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE)
