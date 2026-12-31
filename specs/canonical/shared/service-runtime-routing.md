---
id: "w6t9"
type: shared
title: Contract for placing services in runtimes
status: verified
owners:
  - service-runtime
related:
  - "[[specs/canonical/shared/runtime-execution-roles]]"
  - "[[specs/docs/configuration/service-runtime-routing]]"
  - "[[specs/docs/architecture/service-boundaries]]"
tags:
  - configuration
  - runtime
  - broker
  - routing
implementation:
  - packages/service-config/src/schema.ts
  - services/bootstrap/src/main.ts
---

## Requirements

### BR-x8v4 — Configuration unambiguously identifies the current runtime

The global configuration must contain a non-empty name of the current runtime. The name must start
with a lowercase Latin letter and may contain only lowercase Latin letters, digits, and hyphens.

Workflow configuration must also identify the deployment with `workflows.instance_id`. All runtimes
of the deployment must share this value independently of their executor names.

A runtime must reject a workflow admission secret that is missing, shorter than 32 characters or an
unresolved placeholder. A process that does not use the secret can keep the placeholder.

#### SC-m0i1 — Replicas of a deployment have distinct executor names

Two APIs use different `global.instance` settings and the same deployment ID. The worker accepts
commands from both under that deployment. Omitting the deployment ID prevents startup.

#### SC-n3k7 — Current runtime name is missing

The configuration does not contain the current runtime name or contains an invalid name. Loading the
configuration fails with an explicit error before services are initialized.

### BR-c6p9 — Each service has an unambiguous API owner

The topology must explicitly assign each service one runtime with the `api` role and a single base
HTTP or HTTPS address of the internal broker endpoint. The same service may be assigned to other
runtimes for the `worker` and `scheduler` roles; these assignments do not create additional API
routes.

#### SC-h2f5 — Incomplete or ambiguous API placement

A service has no API owner, is assigned two different API runtimes, has no broker endpoint address,
or the address uses a different protocol. Topology validation fails with an explicit error before
startup. Multiple replicas of the same API runtime are not considered multiple owners. The
Operations API has its own runtime assignment independent of any web listener. Serving the Ops host
from the Admin server leaves the API owners of IAM and Audit unchanged.

### BR-v4d8 — Call locality is determined by the role of the target service

An action and workflow acceptance must be resolved locally only in the runtime assigned as the API
owner of the target service. The presence of a service module, worker group, or schedule in the
current process must not allow local API dispatch. When the API owner is remote, resolution must
return its configured address.

#### SC-q9s1 — Local service without a local API role

Media is loaded in a worker runtime, and its API is placed separately. An outgoing Media action is
routed to the API owner; in the Media API runtime the same action is resolved locally. Both paths
preserve the identity of the calling service and the authorization rules.

### BR-m5w6 — An unknown service does not get an implicit route

A placement request for a service that is absent from the `services` section must fail with an
explicit error and must not select the current runtime or an arbitrary network address.

#### SC-b7j3 — A missing service is requested

A runtime requests placement for a name that is not in the configuration. Resolution fails and
returns neither a local nor a remote route.

### BR-b4j9 — An API runtime has a single broker endpoint

All services of one API runtime must use one normalized address of its internal broker endpoint. A
runtime without the `api` role is not required to declare an inbound broker endpoint. The presence
of an auxiliary readiness or metrics listener must not turn it into an API route.

#### SC-q2v6 — Conflicting addresses of a shared API runtime

The topology specifies different broker endpoints for services of the same API runtime.
Configuration validation fails before initialization; neither address is selected implicitly.

### BR-h3c8 — The logical service name is unambiguous

A service may declare a different logical broker name only explicitly. The configuration key and
explicitly declared logical names must not create two owners of the same qualified prefix.

#### SC-w9d2 — Package name and broker prefix differ

The Notifications service is configured with the `notifications` key and declares the logical name
`notification`. The `notification.send` operation is resolved in the runtime of the Notifications
service, and an attempt to assign the name `notification` to another service results in a
configuration error before startup.
