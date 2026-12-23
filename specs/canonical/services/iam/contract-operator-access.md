---
id: "op6x"
type: contract
title: Instance operator access
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/shared/soc2-ready/s05-authentication]]"
  - "[[specs/canonical/services/workflow-control/contract-operator-inspection]]"
  - "[[specs/canonical/services/operations/contract-instance-settings]]"
  - "[[specs/canonical/services/iam/contract-ownership]]"
  - "[[specs/canonical/services/iam/contract-live-authorization]]"
api:
  - acceptOperatorInvitation
  - ops:Mutation.cancelOperatorInvitation
  - ops:Mutation.inviteOperator
  - ops:Mutation.inviteOwner
  - ops:Mutation.revokeOperator
  - ops:Mutation.setPlatformUserBlocked
  - ops:Query.currentOperator
  - ops:Query.operators
  - iam.operatorBootstrap
  - iam.operatorInvitationAccept
  - iam.resolveOperatorContext
  - iam.operatorCommand
implementation:
  - services/iam/src/services/OperatorContext.ts
  - services/iam/src/services/OperatorFacts.ts
  - services/iam/src/api/graphql-ops/schema/operator.graphql
  - services/iam/src/api/graphql-ops/schema.ts
  - packages/request-context/src/operatorContext.ts
  - scripts/ops-graphql-contract.mjs
  - packages/cli/src/scripts/migrate.ts
  - services/iam/src/workflows/OperatorCommandWorkflow.ts
  - services/iam/src/services/OperatorCommand.ts
  - services/iam/src/repositories/user/operatorAccess.ts
  - services/iam/migrations/domains/1300_operator_access/1300_operator_access__assignment_terms.sql
  - services/iam/src/worker-providers.ts
  - services/iam/src/runtime-declaration.ts
  - services/iam/src/actions/index.ts
  - packages/workflow-runtime/src/core/executionContext.ts
  - packages/service-runtime/src/broker/WorkflowAuthorization.ts
  - packages/service-runtime/src/broker/WorkflowReadAuthorization.ts
  - packages/service-runtime/src/broker/ServiceBroker.ts
  - services/iam/src/api/graphql-ops/server.ts
  - services/iam/src/api/http/server.ts
  - services/iam/docs/application-auth.openapi.overrides.yaml
  - services/iam/src/kernel/Kernel.ts
  - services/iam/src/repositories/user/UserRepository.ts
  - services/iam/migrations/domains/0800_identity/0800_identity__realms.sql
  - services/iam/src/operator.ts
  - services/iam/src/auth/platformUserId.ts
  - services/iam/src/api/http/iamHttpConfiguration.ts
  - admin/src/domains/profile/components/profile-info-header/profile-info-header.tsx
  - scripts/ops-graphql-contract.json
  - services/iam/src/repositories/AuthAccountRepository.ts
  - packages/cli/src/commands/iam.ts
  - packages/rbac/src/operator.ts
  - packages/rbac/src/registry.ts
  - packages/service-config/src/declaration.ts
  - packages/service-framework/src/registries.ts
---

## Requirements

### BR-op61 — Bootstrap and invitation acceptance

Only the deployment operator must be able to bootstrap the first Owner once, by exact active,
verified platform identity. The CLI must bind a short-lived database permit to the user, deployment
actor and random nonce. The private IAM route must verify the permit before queueing. The
transaction must recheck it under the Owner lock and consume it on assignment. Later assignments
must require a single-use expiring invitation from a live Owner, bound to the intended identity,
verified address and role. An operator must not elevate or block themselves. Removal must invalidate
prior authority and outstanding invitations. An Owner must be able to cancel the pending invitation
for a platform user ID from Ops without changing an existing assignment. The account page must offer
redemption only to an account with a verified address and must ask for the code from the invitation.

#### SC-op61 — Competing bootstrap attempts

Two deployment operators name different verified accounts. Exactly one account becomes Owner. The
other account cannot obtain authority through a second invocation or a matching email domain.

#### SC-op62 — Invitation redemption

A different account, a changed address, an expired invitation and an invitation whose issuer lost
authority all fail. Two redemptions by the intended account produce a single assignment. If
cancellation wins the race with redemption, the code stops working. If redemption wins, cancellation
reports no pending invitation and the accepted role remains active. IAM limits each authenticated
recipient to five redemption attempts per minute under normal operation. A missing or expired code
fails before queueing. A later cancellation still wins if the queued command has not yet consumed
the invitation.

### BR-op75 — An assignment has a purpose, an approver and an end

An invitation must state the role, a purpose and an access period. The Owner who issues it is the
approver. IAM must record the approval in the platform audit before the invitation exists and must
reject the command when the record cannot be written. An invitation that these rules forbid must be
refused before the approval is recorded, so the log contains only the denial. The period must start
at acceptance and last between one hour and one year. Only the Owner role may be permanent.

Access must end at the expiry without an operator action. An Ops session must not outlive the
assignment that authorized it. An expired assignment must stay visible to Owners and must grant
nothing. At least one permanent, active and verified Owner must remain. Emergency access must use
the same invitation with a short period.

#### SC-op73 — Temporary Owner access ends

An Owner invites a colleague as Owner for eight hours with an incident number as the purpose. The
colleague signs in to Ops, and the session is limited by the assignment. The permanent Owner cannot
be removed during this time. After the expiry the same session, a refresh and a new sign-in are
refused. The Operators page shows the purpose, the approver and the expired state.

#### SC-op75 — An invitation breaks the rules

An Owner requests access for zero hours, for more than a year, for an unknown role, for their own
account, or permanent access for a role other than Owner. Each request is refused. The audit log has
one denial for each request and no approval, and no invitation exists.

### BR-op76 — Ops writes need a recent sign-in

IAM must sign the context of an Ops mutation only when the operator signed in to Ops within the last
ten minutes, for every service that owns an Ops root. A refresh of the session must not count as a
sign-in. Disclosure of a workflow payload must meet the same condition. Other reads stay available.
The refusal must be distinguishable from a missing capability, so the console can ask the operator
to confirm their identity. The console must not repeat the refused command by itself.

#### SC-op70 — A write after an old sign-in

An operator signed in eleven minutes ago opens the operator list and then revokes a colleague. The
list is returned. The revocation is refused before the owning service receives it. The console opens
the confirmation dialog. After a new sign-in the operator repeats the action and it succeeds. A
request to disclose a workflow payload with the old sign-in is refused in the same way.

### BR-op62 — Continuous Owner availability

IAM must serialize role changes, revocations, blocking and email changes. At least one active
verified Owner must remain after bootstrap. An assigned operator must confirm a new address before
the old address changes even under optional verification. After the assignment expires, the policy
of the realm applies to the former operator.

#### SC-op63 — Concurrent losses of authority

Two Owners are demoted or blocked concurrently. At least one stays active and verified. Removing the
last Owner also fails.

#### SC-op64 — Email change races assignment

When assignment commits first, an optional-verification email change keeps the old verified address
until confirmation. When immediate replacement commits first, the unverified identity cannot receive
an assignment.

#### SC-op74 — A former operator changes the address

Verification is optional, and an operator starts an email change. The old address stays until the
confirmation. After the assignment expires, the same person changes the address, and it is replaced
at once.

### BR-op63 — Operator capabilities are flat

All built-in roles must be able to inspect workflow metadata and health. Only Owner and Admin may
disclose redacted workflow payloads, change operator holds or restore tenants. Only Owner may
request deletion in Ops, configure the instance or schedule instance notices. No operator role may
resume or cancel a workflow, or change a billing hold.

Operator access must deny undeclared capabilities. Owner alone can manage operators. Admin and Owner
can manage users and request audited payloads. Blocking or restoring another operator requires Owner
access. Support and Auditor have read access only to built-in resources. Services can add exact
capabilities to built-in and custom roles without changing tenant permission inheritance.

When Billing is configured, Support, Admin and Owner receive `billing.accounts:read`. Only Admin and
Owner receive `billing.accounts:sync` by default. A reconciliation request does not confer authority
to set or clear a billing hold.

#### SC-op65 — A customer grant has no implicit hierarchy

A custom role granted only an extension write capability cannot read the same resource or manage
operators. An operator without membership receives no tenant permissions.

### BR-op64 — Live authorization

IAM must check the original operator grant, session, verification, block state, role epoch and
required capability before the first sensitive effect. A revoked assignment must not become valid
again through reassignment.

#### SC-f2vb — An enrolled operator uses the private client

An operator enrolled in Admin signs in through Ops. The password starts a challenge for that client.
Only the matching verification can complete login, and the operator still needs an active
assignment.

#### SC-op66 — Revocation during queue delay

An Owner submits a request and loses the original grant before execution. Another valid grant on the
same session and stale cache data cannot authorize the effect. Revocation or replacement closes the
old Ops devices, including their grants. A session on the Admin host remains available. Revoking the
same access again reports no change.

### BR-oc71 — Ops authority is bound to the operation

IAM must exchange a live Ops access token for a short-lived signed context bound to the service,
instance, request body, user, session, original grant, mode, audience and role epoch. The receiver
must recheck live capabilities and any explicit target with IAM. A project link requires its owning
organization. No target is needed for the IAM directory. IAM must withhold the signed context when
Audit cannot acknowledge the admission attempt or its outcome.

The directory must obtain a disclosure receipt and recheck access before returning rows. Malformed
requests must fail before execution. A receiver must distinguish a denial from an unavailable
identity or audit service without exposing resolver details.

#### SC-oc73 — Two services receive independent requests

An operator queries the IAM directory and published profiles in Operations. Each service verifies
its own signed context. A context issued for the directory cannot authorize a profile query.

#### SC-oc71 — A proof is reused

A different operation, another service, a modified signature and a revoked grant each prevent
execution. An authorized request with no project can read the current operator. Changing only the
order of object keys preserves the operation. Missing or invalid expiry values fail validation.

### BR-oc72 — Committed access changes have private history

The IAM transaction must capture the actor, command, target, time, sequence and applied position
with the DBOS result. The subsequent child publication must use that saved evidence until Events
confirms the private fact. An unapplied operation must create no fact.

#### SC-oc72 — Recovery after assignment

An executor stops after assigning a role. Recovery publishes the saved fact under the same command
without applying the assignment again. No integration subscriber receives the private evidence.

#### SC-s7ot — A missing command fact aborts assignment

An operator change reports an applied assignment without its source evidence. IAM aborts the write
before the new authority becomes effective. Recovery of a committed command continues to use its
original fact.
