---
id: "iscx"
type: contract
title: Instance policy and notices
service: operations
parent: "[[specs/canonical/services/operations/index]]"
owners:
  - operations
api:
  - ops:Mutation.setInstanceLimits
  - Query.instanceSettings
  - Query.instanceNotices
  - Mutation.updateInstanceSettings
  - Mutation.setMaintenance
  - Mutation.scheduleInstanceNotice
  - iam.installInstanceSettings
  - iam.deliverInstanceNotice
  - Query.tenantInstance
related:
  - "[[specs/canonical/shared/soc2-ready/s05-authentication]]"
  - "[[specs/canonical/services/audit/contract-security-history]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
  - "[[specs/canonical/services/iam/contract-security-audit]]"
implementation:
  - services/operations/src/runtime-declaration.ts
  - services/operations/src/api/graphql-ops/schema/limits.graphql
  - admin/src/domains/ops/settings/graphql/queries.ts
  - admin/src/domains/ops/settings/page/settings-page.tsx
  - admin/src/domains/ops/settings/components/instance-limits-card.tsx
  - admin/src/domains/ops/settings/components/instance-settings-form.tsx
  - admin/src/domains/ops/settings/components/instance-settings-schema.ts
  - admin/src/domains/ops/settings/components/maintenance-card.tsx
  - admin/src/domains/ops/settings/components/maintenance-schema.ts
  - admin/src/domains/ops/settings/components/notices-card.tsx
  - admin/src/domains/ops/settings/components/schedule-notice-schema.ts
  - admin/src/domains/ops/settings/components/settings-form.tsx
  - admin/src/graphql/ops-types.ts
  - packages/service-config/src/instance-policy.ts
  - services/operations/migrations/domains/0000_foundation/0001_foundation__instance.sql
  - services/operations/src/api/graphql-ops/instance.ts
  - services/operations/src/kernel/Instance.ts
  - services/operations/src/kernel/Kernel.ts
  - services/operations/src/kernel/policyPublication.ts
  - services/operations/src/workflows/instance-command/InstanceCommandWorkflow.ts
  - services/iam/src/actions/index.ts
  - services/iam/src/repositories/organization/instance.ts
  - services/iam/src/infrastructure/notifications/PlatformDeliveryAdapter.ts
  - services/iam/src/services/SystemMail.ts
  - admin/src/localization/intl-provider.tsx
---

## Requirements

### BR-is11 — Persistent instance controls

Operations must restrict settings, maintenance and notice changes to an instance Owner. It must
persist name, default locale, enabled sign-in methods, session and refresh lifetimes, organization
registration policy and maintenance banner. Existing operator recovery, test mail, revocation and
mandatory effects must remain available. Maintenance must close ordinary tenant access and show the
installed banner. The banner must not be shown while maintenance is off, even when its text is
stored. Disabling maintenance must leave individual tenant holds intact.

Each of these changes must require a recent Ops sign-in of the Owner. An Owner whose assignment has
expired must not be able to change them.

#### SC-is11 — An instance restarts under a restriction

An Owner restricts registration and enables maintenance. After IAM installs the settings and
restarts, new tenant work and creation are denied. The Ops API remains accessible. Disabling
maintenance retains the registration policy and removes the banner from the Admin.

### BR-is12 — Observed application

Operations must show the desired revision separately from the last policy IAM confirmed after
commit. It must retry incomplete delivery without allowing stale replies to acknowledge a different
policy or undo a success. A repeated command key with the same input must return its original
result. The settings page must state whether the desired revision is installed, still being applied
or was not installed.

#### SC-is12 — A newer change overtakes an old reply

IAM receives an older revision while a new one is pending. Operations still shows the new revision
as pending through a restart. Only matching confirmation marks it applied. An invalid maintenance
banner leaves both versions unchanged.

### BR-is13 — Platform notices

Operations must own the subject, plain text and delivery instant. IAM must accept a due notice once
for active verified platform users with real addresses, persist independent platform mail deliveries
and return the original audience count on identical replay. A notice must require no tenant, project
or installed tenant mail provider. The Ops API must distinguish acceptance from delivery.

#### SC-is13 — Delivery acknowledgement is lost

A future notice remains queued. At its due time IAM accepts it and the reply is lost. Repeating the
handoff produces one delivery per original recipient. A conflicting body is rejected. The platform
transport can retry an individual message until its original delivery deadline.

### BR-f8op — An Owner controls one installation MFA requirement

The installation must default to optional MFA. Only an instance Owner may change the requirement.
The console must distinguish the requested setting from the installed value. Requiring MFA must keep
password sign-in available, suspend email-code and social sign-in on both platform clients and
preserve their configured preferences for later use. The operator session lifetime and application
realm policies must remain independent. Enforcement must start when IAM commits the matching
revision. The change must produce a private platform fact. Only a change to the requirement may
include the old and new booleans. It must not include any other setting.

#### SC-f8op — Change the policy through Ops

A fresh installation displays optional MFA. A non-owner cannot change it. An Owner enables the
requirement while email codes are configured. The form indicates the affected clients and the effect
on active sessions. An invalid password-disabled configuration is rejected. A delayed or
out-of-order acknowledgement cannot mark a different revision as installed. An Owner can later relax
enforcement without removing any enrolled authenticator.
