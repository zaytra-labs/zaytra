---
id: "tlcx"
type: contract
title: Tenant holds and live admission
service: iam
parent: "[[specs/canonical/services/iam/index]]"
owners:
  - iam
api:
  - iam.setHold
  - iam.clearHold
  - iam.listOrganizationStates
  - iam.getOrganizationOwnerContact
  - iam.authorizeBillingRecovery
  - Query.organizationStates
  - Query.projectStates
  - Mutation.setHold
  - Mutation.clearHold
related:
  - "[[specs/canonical/services/audit/contract-security-history]]"
  - "[[specs/canonical/services/iam/contract-security-audit]]"
implementation:
  - services/iam/src/services/lifecycle/paymentRecovery.ts
  - services/iam/src/api/http/admin-context/adminContextHttpPlugin.ts
  - infra/federation/plugins/admin-context/AdminContextClient.ts
  - infra/federation/plugins/admin-context/index.ts
  - admin/src/domains/workspace/owner-recovery.tsx
  - admin/src/domains/workspace/organizations/page/organizations-page.tsx
  - services/iam/src/repositories/lifecycle/billing.ts
  - packages/broker-contracts/src/actions/iam.ts
  - packages/service-runtime/src/broker/ServiceBroker.ts
  - packages/workflow-runtime/src/registry/WorkflowRegistry.ts
  - services/iam/migrations/domains/1100_lifecycle/1100_lifecycle__tenant.sql
  - services/iam/src/actions/index.ts
  - services/iam/src/runtime-declaration.ts
  - services/iam/src/api/graphql-ops/lifecycle.ts
  - services/iam/src/api/graphql-ops/schema/operator.graphql
  - services/iam/src/api/http/admin-context/AdminContextResolver.ts
  - services/iam/src/repositories/lifecycle/admission.ts
  - services/iam/src/services/lifecycle/application.ts
  - services/iam/src/repositories/lifecycle/states.ts
  - services/iam/src/services/lifecycle/transitions.ts
  - services/iam/src/repositories/organization/instance.ts
  - services/iam/src/services/lifecycle/contracts.ts
  - services/iam/src/services/lifecycle/commands.ts
  - services/iam/src/services/lifecycle/events.ts
  - services/iam/src/services/lifecycle/holdAuthority.ts
  - services/iam/src/workflows/lifecycle/LifecycleWorkflow.ts
---

## Requirements

### BR-tl11 — Authority determines the hold layer

IAM must derive `OPERATOR` from the verified operator with `holds:manage` and `BILLING` from the
configured billing service. Both commands must require a reason and durable command key. Only
`setHold` may accept an external reference. IAM must reject an input containing `source`, an unknown
caller or an unauthorized operator before changing state or emitting a change event. Each change
must record the caller, reason, time and increasing source generation. Repeated requests for the
current value must leave its generation and events unchanged.

An operator must have a recent Ops sign-in to set or clear a hold, request a deletion or restore a
tenant. The configured billing service is not subject to this condition.

#### SC-tl11 — Clear one of two holds

An operator and the billing service set overlapping holds. Clearing the operator layer leaves the
billing layer effective. A forged source and an unconfigured service change neither layer. Only
clearing the billing layer with the configured caller lifts the suspension.

### BR-tl12 — Live tenant admission

Each applicable hold and a deletion cutoff must deny ordinary Admin access and new queued or
scheduled starts with `TENANT_SUSPENDED`. Admission must use current IAM state even with stale
caches. IAM must preserve account access, revocation, audit, authorized recovery and the effects of
admitted work. An independent operator project hold must preserve its active or inactive status,
other projects and organization-wide realms. Release must never replay missed occurrences.

#### SC-tl12 — Nested suspension

A project and its organization are held while work is running. Existing work can settle. A new start
fails. Clearing both organization layers reopens a sibling. The inactive target becomes readable
only after its own hold clears. A delayed occurrence from the closure stays skipped.

### BR-tl13 — Organization registration

IAM must serialize registration changes and admission with instance capacity. `OPEN` permits
ordinary creation and invitation acceptance. `INVITE_ONLY` must require a valid owner invitation.
`CLOSED` and maintenance must block both paths without reserving capacity. Previously accepted work
must remain recoverable. The last installed values must survive a restart and an outage of
Operations. The organizations page must say that creation is by invitation or closed.

#### SC-tl13 — Registration is closed during a restart

A change to closed registration races a creation. After the change commits, a fresh IAM process
rejects ordinary creation and invitation acceptance. Neither attempt reserves a new slot. The
organizations page says that registration is closed.

### BR-tl14 — Application Realm isolation

An organization closure must block new sign-ins, exchanges, refreshes and live use of existing
tokens in its Application Realms. The same closure must preserve sign-out and revocation. A project
hold must leave organization-wide Application Realm access unchanged. An expired Audit call must not
grant a new session or remove the authorization checks on a revocation.

#### SC-tl14 — A second replica observes a hold

A client signs in through one replica. Another replica observes a billing hold, an operator hold and
a pending deletion separately. Each prevents grant use and live authentication while a different
organization's realm remains available. Revocation still works.

### BR-tl15 — Current lifecycle snapshots

An authorized state scan must return current organizations including terminal ones in a stable,
cursor-paged order. It must include the organization ID, owner ID where available, lifecycle,
generation, effective suspension and both recorded layers with source and generation. An open
request with ID, cutoff and deadline must appear only during `PENDING_DELETION`. A targeted lookup
must stay within the requested organization. A snapshot must never imply complete history.

#### SC-tl15 — A delayed consumer reconciles a restore

A consumer reads a pending request, then reads again after restore. The same organization now has a
higher generation, no open request and the surviving holds. After purge the terminal entry can still
be found by ID.

### BR-q4ct — Current owner contact

IAM must disclose only the verified non-synthetic address of the active current owner to the
configured service with a separate contact-read grant. It must compare the submitted owner ID with
current membership. Activation and other public events must contain no contact address.

#### SC-q4ct — A delayed lookup after transfer

A billing service with state-read access alone receives no contact. After a contact grant, a request
for the previous owner fails. A request naming the new verified owner returns only the current
address. A purged organization has no eligible contact.

### BR-q4py — Account recovery for a billing hold

Only the current verified owner of an active organization held solely by billing must be eligible to
read its outstanding balance and request a payment-only session. The gateway must terminate these
operations before ordinary tenant execution. IAM and the configured billing handler must recheck the
account, ownership, target, purpose and current holds on each request. A payment request must carry
a stable command key. The response must grant no workspace, project, management or unrestricted
portal access. No entry must appear without both handlers. Admin must offer the recovery next to the
organization list, whether or not the held organization is listed. Only provider reconciliation can
request release of the billing layer.

The configured service must supply exactly one recovery binding through its platform declaration or
project module. IAM must reject an ambiguous binding even if both actions are registered.

#### SC-q4py — A payment session is restricted to the eligible owner

A member, an unverified owner and a former owner fail even on direct requests. The verified owner
sees a balance and can request payment without a tenant selection. An operator hold, a deletion
request or removal of the module closes the path. Settling the invoice leaves any independent
operator hold in effect.
