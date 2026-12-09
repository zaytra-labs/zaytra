# Bootstrap

Modular monolith — the composition root of Zaytra services.

## Overview

Bootstrap runs, in a single process, the services assigned to the current runtime. Service modules
are loaded through the unit registry (`getRegisteredService` from `@zaytra/service-config`), which
merges the platform manifest `platform.json` and the client project manifest
`.zaytra/build/project.json`. In the monorepo `platform.json` is written by `yarn zaytra build`
(`.zaytra/build/platform.json`); for a client, `dist/platform.json` of the installed `zaytra`
package is used; `ZAYTRA_PLATFORM_MANIFEST` overrides the path. The project root is determined by
`zaytra.yml`. A service that is in neither manifest, or the same name in both manifests, stops
startup. Services communicate through the service-runtime HTTP broker; background commands are
executed by DBOS workflows.

## Configuration

Configuration is read from `zaytra.yml` at the workspace root (or from `CONFIG_FILE`). The set of
services of a process is defined by the `runtimes.<name>` entry; the current runtime is
`global.runtime` or `ZAYTRA_RUNTIME`:

```yaml
global:
  runtime: monolith

runtimes:
  monolith:
    services:
      - apps
      - notifications
      - audit
      - media
      - project
      - iam
      - events
      - workflow-control
    roles:
      - api
      - worker
      - scheduler
    worker_groups:
      - operations
      - mutations
      - maintenance
```

More details: `specs/docs/configuration/bootstrap-config.md`.

### Environment variables

```bash
# Runtime selection from zaytra.yml
ZAYTRA_RUNTIME=monolith

# DBOS system database (required)
DBOS_DATABASE_URL=postgres://...

# Workflow admission secret (at least 32 characters)
ZAYTRA_WORKFLOW_ADMISSION_SECRET=...

# Broker tokens
ZAYTRA_BROKER_TOKEN=...
```

## Services

| Service            | Purpose                                       |
| ------------------ | --------------------------------------------- |
| `apps`             | Management of applications and their config   |
| `audit`            | Change history and audit log                  |
| `events`           | Event storage and dispatching                 |
| `iam`              | Identity and access management                |
| `media`            | Storage of files and media resources          |
| `notifications`    | Notification definitions, templates, delivery |
| `project`          | Project settings and locales                  |
| `workflow-control` | Control plane DBOS workflows                  |

Applications are enabled by the `services.apps.applications.<code>` entry, where the code is the
name of the App directory in `apps/` (for example, `zaytra-smtp`, `test-twilio`); the App module is
taken from the platform manifest.

## Running

```bash
yarn dev
yarn build
```

## Shutdown

On `SIGINT` and `SIGTERM`, bootstrap withdraws readiness, stops accepting new broker requests, waits
for workflows to finish within `workflows.drain_timeout_ms` and closes the application context.
