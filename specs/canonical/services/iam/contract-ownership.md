---
id: "ownx"
type: contract
title: Ownership admission and transfer
service: iam
parent: "[[specs/canonical/services/iam/index]]"
owners:
  - iam
api:
  - ops:Mutation.initiateOwnership
  - Query.ownershipOffers
  - Mutation.proposeOwnership
  - Mutation.organizationUpdate
  - iam.ownershipProposal
related:
  - "[[specs/canonical/services/iam/contract-deletion-recovery]]"
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
implementation:
  - services/iam/src/authorization/organizationInput.ts
  - services/iam/src/api/graphql-admin/schema/organization.graphql
  - services/iam/src/api/graphql-ops/server.ts
  - services/iam/src/repositories/user/operatorAccess.ts
  - services/iam/src/repositories/organization/capacity.ts
  - services/iam/src/resolvers/admin/OrganizationMutationResolver.ts
  - services/iam/src/resolvers/admin/OrganizationQueryResolver.ts
  - services/iam/src/services/ownershipRequest.ts
  - services/iam/src/workflows/ownership-proposal/OwnershipWorkflow.ts
  - services/iam/src/workflows/ownership-proposal/dto/index.ts
  - services/iam/migrations/domains/1000_capacity/1000_capacity__limits.sql
  - admin/src/domains/workspace/offers.tsx
  - admin/src/domains/workspace/hooks/use-transfer-ownership.ts
  - services/iam/src/repositories/organization/ownership.ts
---

## Requirements

### BR-own1 — Owner invitations

An operator invitation must reserve nothing before acceptance by the verified address. Acceptance
and self-service must use the same instance and owner capacity checks.

GraphQL must distinguish invitation and transfer IDs from organization IDs. Directory search must
accept the displayed owner ID and treat handle and display name fragments literally. Admin must show
each open offer to its recipient with the name and handle of the organization, together with the
action that accepts it.

An operator must have a current assignment and a recent Ops sign-in to invite an Owner or to start a
transfer of ownership.

#### SC-own4 — Directory lookup

An operator pastes a displayed owner ID and finds the associated organizations. A percent sign or
underscore matches only a literal character. Recipient offers return the same typed invitation or
proposal ID used by acceptance.

#### SC-own1 — Two paths compete

With one slot available, only one of a verified invitation acceptance and a concurrent creation
succeeds.

### BR-own2 — Transfer authority

A verified owner or an authorized operator must propose another active system administrator.
Acceptance must require recipient reauthentication and revalidate the initiator, owner generation,
membership and capacity under lock.

The proposal mutation must return a typed proposal ID on success and field-specific user errors on
expected rejection. Sending a proposal alone does not transfer ownership. The recipient must see the
pending offer in Admin with the name and handle of the organization and accept it there.

#### SC-own2 — Blocked owner

An operator initiates transfer for a blocked owner without restoring access. Revocation before
acceptance invalidates the proposal, and the recipient's offer can no longer be accepted.

#### SC-s7ow — Admission alone cannot transfer ownership

An operator obtains a signed context but does not complete an ownership request. The admission
record is visible independently of ownership history. The context alone creates no ownership fact.

### BR-own3 — Atomic ownership

Creation and acceptance must serialize destination capacity and count each organization once.

#### SC-own3 — Last slot

Two acceptances compete for one slot. Only one changes owner and emits a change. Replaying the
winner changes neither count.
