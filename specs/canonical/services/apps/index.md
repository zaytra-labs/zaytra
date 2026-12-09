---
id: "10fq"
type: service
title: Apps service specification
status: draft
service: apps
owners:
  - apps
implementation:
  - services/apps/src/http-ingress/AppsHttpIngress.ts
  - services/apps/src/http-ingress/AppHttpHostFactory.ts
includes:
  - spec: "cpc7"
    ref: "[[specs/canonical/services/apps/capability-contracts]]"
  - spec: "apd4"
    ref: "[[specs/canonical/services/apps/app-discovery]]"
  - spec: "crd1"
    ref: "[[specs/canonical/services/apps/capability-readiness]]"
  - spec: "1s09"
    ref: "[[specs/canonical/services/apps/admin-queries]]"
  - spec: "3bta"
    ref: "[[specs/canonical/services/apps/workflow-app-activation]]"
  - spec: "4l3d"
    ref: "[[specs/canonical/services/apps/workflow-app-installation-create]]"
  - spec: "61qt"
    ref: "[[specs/canonical/services/apps/workflow-app-installation-delete]]"
  - spec: "55um"
    ref: "[[specs/canonical/services/apps/workflow-app-installation-lifecycle]]"
  - spec: "mm7z"
    ref: "[[specs/canonical/services/apps/workflow-app-installation-update]]"
  - spec: "486j"
    ref: "[[specs/canonical/services/apps/workflow-app-smtp-install]]"
  - spec: "48lu"
    ref: "[[specs/canonical/services/apps/workflow-app-smtp-uninstall]]"
  - spec: "2itz"
    ref: "[[specs/canonical/services/apps/workflow-app-smtp-update]]"
  - spec: "x29o"
    ref: "[[specs/canonical/services/apps/workflow-app-test-twilio-install]]"
  - spec: "35be"
    ref: "[[specs/canonical/services/apps/workflow-app-test-twilio-uninstall]]"
  - spec: "1qj1"
    ref: "[[specs/canonical/services/apps/workflow-app-test-twilio-update]]"
tags:
  - apps
---

## Requirements

### BR-ing1 — Public ingress distinguishes a missing installation from a transient failure

A request to a public App address must get 404 only when the installation does not exist, belongs to
another App, or does not serve requests. A database, broker, or Redis failure while checking the
address must produce 503 with `Retry-After` so that the provider retries the delivery. Before the
receiver token is checked, the request must pass a cheap limit per "installation + client" pair, and
after the installation is resolved, separate limits for provider callbacks and for pages the user
opens, each per client. There must be no shared installation-wide limit that a single client could
exhaust on the provider's behalf. A form callback body with a repeated field or with too many fields
is rejected with 400.

#### SC-ing1 — Database unavailable during a callback

The provider sends a callback while the Apps database is temporarily unavailable. The response is
503 with `Retry-After`; after recovery, the redelivery is accepted.

#### SC-ing2 — User opens an App page repeatedly

A user opens an App page many times and exhausts their page limit. Provider callbacks for the same
installation from a different address continue to be accepted.

### BR-ing2 — Public address lease is bounded and is not silently shortened

A request for a public address with a lease term beyond the platform ceiling must be rejected before
the App calls the provider, with the error `APP_HTTP_LEASE_UNAVAILABLE` and no effect; the term must
not be silently shortened. A provider-side operation for which the required callback lease cannot be
issued is not created. The admin sees the receiver endpoint state: the lease term of the active
token, the token being revoked and when it expires, and the reason the next scheduled rotation is
waiting.

#### SC-ing3 — Operation term beyond the lease ceiling

An App requests a callback address with a term beyond the lease ceiling. The address request is
rejected with the error `APP_HTTP_LEASE_UNAVAILABLE`, and the App does not call the provider.
