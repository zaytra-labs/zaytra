---
id: "crd1"
type: feature
title: App capability configuration readiness
status: draft
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
---

## Requirements

### BR-crd1 — Readiness is separate from installation

Every app must implement the required readiness read contract and a separate recheck contract. Apps
must provide the overall installation status and the readiness of each declared app capability:
NOT_CONFIGURED, CHECKING, READY, INVALID, or UNAVAILABLE. The response must contain the reason code,
the mode when present, the configuration revision, and the time of the last check. An ACTIVE
installation and the presence of secrets must not by themselves mean READY. Readiness must not
contain secret values.

#### SC-crd1 — App installed without a connection

Mailer is installed and active, but there is no active SMTP connection. The notifications readiness
is NOT_CONFIGURED with the reason SMTP_ACTIVE_CONNECTION_REQUIRED. Admin shows that the app needs to
be configured.

### BR-crd2 — The app owns the configuration check result

Apps must obtain readiness through the readinessAction declared in the accepted manifest. The action
must read the app's stored data without external requests and without changing state. For apps
without an external check, readiness may be computed from local configuration rules. READY means
these rules are satisfied, not a guarantee that the external service is available. The status must
refer to the current revision and the active configuration generation. A previous successful check
of another generation must not make the new configuration ready.

#### SC-crd2 — Replacing a checked configuration generation

The installation uses a checked configuration generation. After a new generation is published,
readiness reflects the check result of the new generation and the new revision. While there is no
result, Admin shows CHECKING, not the READY of the previous generation.

### BR-crd3 — Undetermined readiness does not allow connecting

When the declared action is missing, the app is unavailable, the response is invalid, or the
installation changes during the read, Apps must return UNAVAILABLE. The readiness read must check
that the installation belongs to the organization and project; an app must not obtain the readiness
of other installations through the platform contract.

#### SC-crd3 — Request for an installation of another project

A service requests the readiness of an installation with the identifier of another project. Apps
rejects the request before calling the app action.

#### SC-crd4 — App is updated during the read

After the read started, the installation's accepted manifest changed or the installation stopped
being ACTIVE. The obtained result is not shown as READY; Apps returns UNAVAILABLE.

### BR-crd4 — The capability owner does not rely on displayed readiness

Admin must offer readiness-dependent actions only when the status is READY and the mode is
determined and supported. The capability owner service must recheck the configuration before
creating a dependent resource, regardless of previously displayed readiness. Readiness is read only
by platform services; a call with an App context is rejected.

#### SC-crd5 — Creating a resource from a checked configuration

The app reports READY. Before creating a dependent resource, the capability owner reads readiness
again and creates the resource only when it is READY.

#### SC-crd6 — Configuration became invalid after the page loaded

Admin loaded READY, and then the app check found an invalid configuration. An action attempted from
the previously loaded page is rejected by the server; the dependent resource is not created.

### BR-crd5 — Overall readiness does not depend on assigned routes

Capability readiness must be determined by the accepted manifest, not by the presence of route
assignments. The overall installation status is denoted by the absence of a capability. For an app
with several capabilities, an overall READY is allowed only when every capability is READY. For
mixed states, the overall status priority is: INVALID, NOT_CONFIGURED, UNAVAILABLE, CHECKING, READY.
The interface must show the capability name next to its status.

#### SC-crd7 — App without capabilities

The app has no declared capabilities. Until its configuration is complete, the overall status is
NOT_CONFIGURED; after configuration, it is READY in the app list. The absence of capabilities does
not hide the overall status.

#### SC-crd8 — Partially configured app

For an app with two capabilities, one is ready and the other is not configured. Apps returns READY
for the first and NOT_CONFIGURED for the second. The overall status is not READY; the interface
distinguishes these capabilities.

#### SC-crd9 — Capability not yet assigned to a resource

The app is installed, but its capability with a resource assignment is not assigned yet. Apps
returns the capability readiness according to the manifest and the overall installation status, even
if the assignment list is empty.

### BR-crd6 — Recheck is available before the domain account is created

A user with permission to change the project's apps must be able to recheck the current
configuration without replacing secrets and without creating a dependent resource. The command
checks that the installation belongs to the current organization and project. Reading readiness and
refreshing the page do not trigger a check of the external provider. A new explicit attempt must
start a new check rather than return the stored outcome of the previous failed command.

#### SC-crda — Recovery after a transient provider failure

While a configured app is being checked, the provider is temporarily unavailable, and readiness is
UNAVAILABLE. After the provider recovers, the user selects "Check settings". The check runs with the
same configuration on behalf of the verified user, and the result is stored as READY. Re-entering or
rotating secrets is not required.

#### SC-crdb — Recheck without change permission

A user with read-only permission sees the stored readiness. The recheck command is rejected before
the external request and does not change the stored result.

### BR-crd7 — The contract is checked when the app is registered

The manifest must contain both readiness actions. The runtime must reject an app that did not
register the declared actions or declared the read action without the read-only flag.

#### SC-crdc — App did not implement the required contract

The app did not declare the readiness action or did not register it. The manifest or registration
check fails; the app does not become available as a healthy runtime.

### BR-crd8 — The app list shows a single final state

In the app list, Admin must show one state tag for each app. The installation state takes priority
over readiness. For an ACTIVE installation, the tag must reflect the overall readiness result with
an absent capability: READY — "Ready to use", NOT_CONFIGURED — "Setup required", CHECKING —
"Checking", INVALID — "Configuration error", UNAVAILABLE or no result — "Check unavailable".
Detailed capability statuses must remain available inside the app.

In the app card, the final tag must be shown next to the name and version by the same rules as in
the list. A separate readiness panel must not be shown. For an ACTIVE installation, the recheck
button must be in the general information section, and detailed capability statuses in the access
and capabilities section. Before activation, during lifecycle operations, and while the installation
is suspended, an unavailable check must not be shown as a configuration problem.

#### SC-crdd — Active app requires configuration

An ACTIVE installation has the overall result NOT_CONFIGURED. The list shows the single tag "Setup
required". When the app is opened, detailed capability check results are available.

#### SC-crde — Update takes priority over stored readiness

The app is being updated, and the stored overall readiness result is READY. The list shows the
single tag "Updating".

#### SC-crdf — Active app without a check result

An ACTIVE installation has no overall readiness result. The list shows the single tag "Check
unavailable".

#### SC-crdg — Readiness check is not shown during installation

The user starts installing an app. While the installation has the INSTALLING status, the general
information section shows the tag "Installing", even if the server returns UNAVAILABLE. After the
transition to ACTIVE, the tag reflects the current readiness result and the recheck button appears.
A separate readiness panel is not shown.
