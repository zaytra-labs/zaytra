---
id: "k3m8"
type: shared
title: Contract for composing services in a runtime
status: verified
owners:
  - bootstrap
depends_on:
  - "[[specs/canonical/shared/service-runtime-routing]]"
related:
  - "[[specs/canonical/shared/runtime-execution-roles]]"
  - "[[specs/docs/configuration/bootstrap-config]]"
  - "[[specs/docs/architecture/service-boundaries]]"
tags:
  - bootstrap
  - runtime
  - composition
  - services
---

## Requirements

### BR-m8c3 — A runtime starts only the assigned services and roles

Bootstrap must determine the composition of the process from the explicit assignments of services,
roles, and worker groups of the current runtime. Shared domain components are allowed, but inbound
API handlers, schedules, and job receiving must be enabled only by the corresponding roles.
Assignments of another runtime must not be implicitly activated because a service module is
imported.

#### SC-y5r1 — Mixed placement of services and roles

IAM and Notifications are assigned to the current API runtime, and Media to a separate worker
runtime. The first starts the IAM and Notifications APIs, does not start their workers or schedules,
and does not load Media. The second loads the assigned Media groups without GraphQL and the inbound
broker API.

### BR-d9w4 — One executable bootstrap supports any allowed grouping

The same executable bootstrap artifact must support a monolith, a single service, and a group of
services without service-specific entrypoint variants. Changing an allowed grouping must be done by
changing the placement in the configuration and must not require changing the business code of
services.

#### SC-h6p2 — Extracting a service from a group

Notifications is first assigned to one runtime together with IAM, then assigned to a separate
runtime. After processes are started from the same artifact, the first loads only IAM, the second
only Notifications, and the public contracts of both services are preserved.

### BR-v3k7 — Each started service has a composition declaration

Bootstrap must resolve the name of an assigned service to a single declaration of its roles, loaded
components, workflows, groups, and queues. The service module is taken only from the manifest of the
built platform (`platform.json`) or the manifest of the built units of the client project
(`.zaytra/build/project.json`); a service configuration with the `package` package path key must be
rejected. Bootstrap finds the project root and both manifests by itself. A service that is absent
from both manifests, a service or App declared in both manifests under the same name, or a missing
or ambiguous declaration must result in an error before the shared infrastructure and service
listeners start. The placement must reference groups declared by the service without overriding
which queues the workflows belong to.

#### SC-n4x8 — No declaration for an assigned role

The topology assigns a service a role or group for which bootstrap cannot resolve a declaration.
Startup fails with an explicit error, the runtime does not become ready, and it does not partially
start the other services.

#### SC-k3pm — The assigned service is not in the manifests

The topology assigns the `billing` service to the current runtime, but it is neither in the built
platform manifest nor in the client project manifest. Bootstrap fails with an error containing the
service name and the paths of both manifests and does not start the other assigned services.

#### SC-w7f2 — A client project service has the same name as a platform service

The client project has built its own `iam` service, and the project manifest declares it alongside
the platform `iam`. Bootstrap fails with an error that names both manifests and requires renaming
the project service, and does not start any service.

#### SC-b4q6 — A client project service starts alongside the platform

The client project has built a `billing` service, and the topology assigns `iam` and `billing` to
the current runtime. Bootstrap finds the project root from the configuration, takes `iam` from the
manifest of the installed platform package and `billing` from the project manifest, and starts both
services.

#### SC-k3pq — The service configuration specifies a package

The `services.media` entry contains the legacy `package` key. Configuration validation fails with an
error containing the key path, and the runtime does not start.

### BR-c2q9 — Co-location does not erase the logical boundaries of a service

Each service within a shared process must retain its own caller name, ownership of actions and
workflows, and configuration scope. A local call optimization must not allow one service to register
operations on behalf of another or to bypass inter-service authorization.

#### SC-r6t4 — A local call inside a composite runtime

Notifications and IAM run in one process, and Notifications calls an IAM action through the service
broker. The call is executed locally, but the receiving operation sees Notifications as the calling
service and applies the same authorization rules as for an HTTP call from a separate runtime.

### BR-e8h3 — A runtime without local services does not start

Bootstrap must reject a configuration in which no service is assigned to the current runtime. Such a
process must not open a broker endpoint, start workflow workers, or report readiness.

#### SC-u5d7 — Unknown current runtime name

The current runtime name is syntactically valid, but no configured service is owned by it. Bootstrap
terminates startup with an explicit error before the shared infrastructure is created.
