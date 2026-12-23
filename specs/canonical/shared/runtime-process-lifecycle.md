---
id: "f7n2"
type: shared
title: Composite runtime lifecycle contract
status: verified
owners:
  - bootstrap
depends_on:
  - "[[specs/canonical/shared/runtime-service-composition]]"
related:
  - "[[specs/canonical/shared/runtime-execution-roles]]"
  - "[[specs/docs/configuration/bootstrap-config]]"
tags:
  - bootstrap
  - runtime
  - lifecycle
  - dbos
---

## Requirements

### BR-x4n6 — Shared infrastructure is created once for the assigned roles

Bootstrap must create shared infrastructure components no more than once per process and only for
the assigned roles. The inbound broker listener must start with the `api` role, the scheduler with
the `scheduler` role, and receiving workflow jobs with the `worker` role. Service components must
receive dependencies from a single application context without a repeated global lifecycle.
Auxiliary readiness and metrics are allowed for any role.

#### SC-s7k1 — Starting a shared API composition

Three services are assigned to one runtime with only the `api` role. They use a shared broker
listener and supported shared connections. The scheduler and receiving workflow jobs are not
started.

### BR-w3m9 — Receiving jobs is limited to the assigned groups

Bootstrap must start no more than one executing workflow runtime per process with the `worker` role.
The allowed queues must be derived from explicit assignments of service groups and must limit both
the initial connection and the subsequent queue discovery and recovery. Registration of local queues
by itself must not be considered a limit on receiving jobs.

#### SC-l8v2 — A queue of an unassigned group

A Media worker is assigned the `imports` group. A queue of the `maintenance` group of the same
service appears in the shared database. The worker continues to execute only `imports` and does not
receive jobs from the new queue after discovery or recovery.

### BR-p5c7 — Resource conflicts are detected before readiness

Before declaring readiness, bootstrap must verify the compatibility of shared connections, queue
declarations, and exclusive resources activated by the assigned roles. The port check must take into
account only the listeners being started, including auxiliary readiness and metrics listeners for
any role. Matching ports of disabled APIs must not be considered a conflict. An unresolvable
conflict must terminate the startup of the whole runtime with an explicit diagnostic error.

#### SC-t2h6 — Two local services use the same listener port

Two services of one runtime must start an API listener on the same port. Bootstrap detects the
conflict, does not report readiness, and does not leave one service running after the second one
fails.

#### SC-t2h7 — Matching ports of disabled APIs

Two services are assigned to one runtime with only the worker role and have the same configured
GraphQL port. Bootstrap does not start these API listeners and does not reject the composition
because of their matching ports. When the other dependencies are ready, the runtime becomes ready.

#### SC-z1ra — Auxiliary port conflict in a background runtime

A runtime with only the worker role must start two auxiliary listeners on the same port. Bootstrap
rejects startup before readiness, despite the absence of the API role.

#### SC-j9r4 — Incompatible shared database connections

Two local services require one shared database client but specify an incompatible server or
database. Bootstrap terminates startup with a compatibility error and does not pick the
configuration of the first service.

#### SC-f3x8 — Duplicate workflow queue name

Two declarations of local services contain the same workflow queue name with incompatible
parameters. Bootstrap rejects the composition before starting workflow workers and names the
conflicting services.

### BR-k6d1 — Readiness means readiness of the whole composition

A runtime must report readiness only after the shared infrastructure and all assigned services have
been initialized successfully. A startup failure of any required service must leave the runtime not
ready and initiate closing of the resources already created.

#### SC-q7b5 — Initialization failure of one service

One of several local services cannot initialize a required dependency. The runtime does not report
readiness, closes the previously opened listeners and connections, and exits with an error.

### BR-m2y9 — Process termination stops the whole composition

On a graceful termination signal, bootstrap must stop accepting new broker calls, stop local
services and workflow workers, and close shared resources. Repeated termination must not leave a
listener, worker, or connection active.

#### SC-v8n3 — Graceful termination of a composite runtime

A runtime with several services receives a termination signal while running. It stops accepting new
internal calls, completes the established lifecycle of all local services, and releases shared
resources without hanging listeners.
