---
id: "apd4"
type: feature
title: Config-driven discovery of apps and their workflows
status: verified
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
implementation:
  - services/apps/src/runtime/app-discovery.ts
  - services/apps/src/runtime/app-admission.ts
  - services/apps/src/runtime/AppsRuntimeHost.ts
  - services/apps/src/repositories/secret/AppInstallationSecretRepository.ts
  - packages/service-config/src/platform-manifest.ts
  - packages/service-config/src/unit-registry.ts
  - services/apps/src/runtime.ts
  - packages/app-sdk/src/index.ts
tags:
  - app-sdk
  - workflow
related:
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
---

## Requirements

### BR-apd1 — The set of apps is defined by configuration

Apps must load only the apps listed in `services.apps.applications.<code>` that are not disabled
(`enabled: false`). The entry code must match the App code in the built platform manifest
(`platform.json`) or in the manifest of the client project's built units (`project.json`), where the
App code is the name of its directory: the build and the gateway use it to construct the App
subgraph route. The App module is taken only from the manifests; an entry with the module path key
`module` must stop startup. An App missing from both manifests, an App with the same code in both
manifests, a module without an App definition, and a mismatch between the definition code and the
entry code must stop startup. A test app declared as `sandboxOnly` in its definition must not start
in live mode. Adding an app must not require changes to the Apps service.

#### SC-apd1 — App definition with a foreign code

The App directory `mailer` from the platform manifest exports an App definition with the code
`smtp`, and the configuration enables `services.apps.applications.mailer`. Apps startup fails before
the apps are registered, so the gateway does not call a subgraph route that does not exist.

#### SC-apd5 — App not in the manifests

The configuration enables `services.apps.applications.mailer`, but the App `mailer` is in neither
the built platform manifest nor the client project manifest. Apps startup fails with an error that
names both manifests, before the apps are registered.

#### SC-apd7 — Client project App

The client project has built the App `crm`, and the configuration enables
`services.apps.applications.crm`. Apps loads `crm` from the project manifest together with the
enabled platform Apps.

#### SC-apd6 — App entry specifies a module

The entry `services.apps.applications.mailer` contains the legacy `module` key with a package name.
Apps startup fails with an error naming the key path, before the apps are registered.

#### SC-apd2 — Test app in live

A test app is enabled in the live environment configuration. Apps startup stops with an error; in
sandbox the same app starts.

### BR-apa1 — A live deployment runs only approved Apps

In a live environment every enabled App must have an `approval` in its configuration entry. The
approval must name the owner, the supplier, the reviewed version, the approved permissions, the
external destinations and the data that leaves the platform. A missing or invalid approval, another
App version, a manifest permission outside the approval or a placeholder of the project template
must stop startup before any code of the App runs. A sandbox may omit the approval, but it must
check one that is present.

For every running App the host must log one inventory record with the approval, the capabilities,
the workflows and the names of the secrets. The record must not contain secret values.

#### SC-apa1 — An App update asks for a new permission

The approval of `crm` covers version `1.2.0` and one permission. The new build has version `1.3.0`
and asks for a second permission. Startup in staging fails and names the version. After the review
the deployment changes the approval, and the App starts.

### BR-apa2 — Withdrawing an App revokes its credentials

A disabled App must not receive new calls, schedules or deliveries. An entry with `withdrawn: true`
must also be disabled. At startup the host must then revoke the stored secrets and receiver tokens
of all its installations and delete its staged values. A repeated start must not change anything.
The revoked names and the installations must remain available for review.

#### SC-apa2 — Withdraw a provider in every project

The provider `crm` is installed in two projects. An engineer sets `enabled: false` and
`withdrawn: true` in a reviewed change and deploys it. Calls to `crm` are refused, and no
installation has a readable secret. The configuration change identifies who authorized the
withdrawal.

### BR-apd2 — App workflows are declared in the manifest

Every workflow or saga an App registers must be declared in the manifest `workflows` with an
execution mode, and for a queue, with a group, a queue, and a partitioning scope, plus access
policies. Installation lifecycle workflows must be part of `workflows`. DBOS declarations for app
workflows must be derived from the manifests of the enabled apps; the Apps service must not list the
workflows of individual Apps. Registering an undeclared workflow must be rejected with the error
`APP_WORKFLOW_NOT_DECLARED`, and a workflow that is declared but not registered must stop App
startup.

Combining manifest workflows with platform workflows must preserve the platform audit contracts,
including declarations for private events.

#### SC-apd3 — App registers an undeclared workflow

An App tries to register a workflow that is not in the manifest `workflows`. The registration is
rejected with the error `APP_WORKFLOW_NOT_DECLARED`.

#### SC-apd4 — The declaration is derived from the manifest

The App manifest declares the workflows `install`, `update`, and `uninstall`. The Apps service
declaration contains the direct workflows `apps.<code>.install`, `apps.<code>.update`, and
`apps.<code>.uninstall` for them, without listing them manually in the service.
