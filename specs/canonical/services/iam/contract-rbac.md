---
id: "rbac"
type: feature
title: IAM access scopes and operation contracts
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/audit/contract-security-history]]"
  - "[[specs/canonical/services/iam/workflow-user-update-profile]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
  - "[[specs/canonical/services/iam/contract-live-authorization]]"
  - "[[specs/canonical/services/iam/contract-realm-account]]"
implementation:
  - services/iam/src/services/lifecycle/commands.ts
  - services/iam/src/resolvers/admin/deletion.ts
  - services/iam/src/services/lifecycle/transitions.ts
  - services/iam/src/services/lifecycle/purge.ts
  - services/iam/src/workflows/lifecycle/PurgeTenantWorkflow.ts
  - services/iam/src/workflows/lifecycle/LifecycleWorkflow.ts
  - services/iam/src/workflows/mutationAuthorization.ts
  - services/iam/src/context/types.ts
  - services/iam/src/runtime-declaration.ts
  - services/iam/src/authorization/organizationRole.ts
  - packages/rbac/src/metrics.ts
  - packages/observability/src/authorization.ts
  - packages/service-runtime/src/broker/AdminContextAuthProvider.ts
  - services/iam/src/__tests__/module-boundaries.test.ts
  - services/iam/benchmarks/admin-context.ts
  - services/iam/src/repositories/organization/MembershipRepository.ts
  - services/iam/src/repositories/organization/RoleRepository.ts
  - packages/workflow-runtime/src/registry/CommandResults.ts
  - services/iam/migrations/domains/0700_identity/0702_identity__command_effects.sql
  - services/iam/migrations/domains/0700_identity/0700_identity__one_owner.sql
  - services/iam/src/repositories/organization/OrganizationRepository.ts
  - services/iam/src/repositories/models/authorization.ts
  - services/iam/src/repositories/project/ProjectRepository.ts
  - services/iam/src/repositories/user/UserRepository.ts
  - services/iam/src/authorization/accessScope.ts
  - services/iam/src/casbin/systemRoleGrants.ts
  - services/iam/src/services/RolePermissionPolicy.ts
  - packages/rbac/src/authorization.ts
  - packages/rbac/src/index.ts
  - packages/rbac/src/registry.ts
  - packages/rbac/src/validators.ts
  - services/iam/src/authorization/AuthorizationPolicy.ts
  - services/iam/src/authorization/authorizationSnapshot.ts
  - services/iam/src/authorization/operationAccess.ts
  - services/iam/src/authorization/organizationTransitions.ts
  - services/iam/src/casbin/CasbinEvaluator.ts
  - services/iam/src/kernel/Authorizable.ts
  - services/iam/src/kernel/Kernel.ts
  - services/iam/src/services/ApplicationOAuthClientManagementService.ts
  - services/iam/src/resolvers/admin/ApplicationMutationResolver.ts
  - services/iam/src/kernel/types.ts
  - services/iam/src/loaders/RoleLoader.ts
  - services/iam/src/repositories/Repository.ts
  - services/iam/src/repositories/authorization/AuthorizationStateReader.ts
  - services/iam/src/repositories/authorization/lockAuthorizationFacts.ts
  - services/iam/src/repositories/organization/roleViews.ts
  - services/iam/src/resolvers/admin/RoleResolver.ts
  - services/iam/src/resolvers/admin/projectArguments.ts
  - services/iam/src/authorization/writeDomain.ts
  - services/iam/src/services/authorize.ts
  - services/iam/src/services/commandAuthorization.ts
  - services/iam/src/services/organizationCommand.ts
includes:
  - spec: "t9b6"
    ref: "[[specs/canonical/shared/tenant-isolation]]"
tags:
  - iam
  - authorization
---

## Requirements

### BR-rb01 — Each operation has its own authority and scope

IAM must enforce the following minimum conditions. A permission denotes effective access in the
specified domain. A permission exception must still satisfy every other condition. The ownership,
member and role rows identify positions of `Mutation.organizationUpdate` and share its commit and
command identity. The `authorize` decision is exposed as `Query.authorizationCheck`.

| Operation            | Required authority                                           | Observable boundary                                                                                | Example |
| -------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- | ------- |
| `authorize`          | Current platform session                                     | Check one valid tuple without changing state                                                       | SC-7ygn |
| `projectRead`        | `project.profile:read` in the project or `org.projects:read` | Return only ready projects in the verified organization, including inactive ones                   | SC-m4y7 |
| `organizationCreate` | Active platform user                                         | Reserve capacity and create ownership with the role catalog, then await policy and Media readiness | SC-oc16 |
| `organizationUpdate` | Each position, `org.profile:write` for fields                | Commit every position together or roll back all positions                                          | SC-ou26 |
| `ownership`          | Reauthenticated proposed recipient                           | Accept a proposal as a system org admin and preserve assignments                                   | SC-ow11 |
| `memberInvite`       | `org.members:write` and delegation of all roles              | Create one non-owner membership and every requested assignment                                     | SC-mi18 |
| `memberAccessGrant`  | `org.members:write` and delegation                           | Give another member a first assignment in one domain                                               | SC-ar15 |
| `memberRoleChange`   | `org.members:write` and delegation                           | Change another member's existing assignment in place                                               | SC-mc18 |
| `memberAccessRemove` | `org.members:admin`                                          | Revoke one other user's assignment and preserve membership                                         | SC-ma17 |
| `memberRemove`       | `org.members:admin`                                          | Remove another user's membership and all assignments in this organization only                     | SC-mr18 |
| `organizationDelete` | Verified owner with `org.profile:admin` or instance Owner    | Cut off all tenant access and preserve domains until purge                                         | SC-od24 |
| `projectCreate`      | Membership and `org.projects:write`                          | Create the project, catalog and creator's admin assignment together, then await Media              | SC-u2m6 |
| `projectUpdate`      | `project.profile:write` in the selected project              | Replace its identity fields together and preserve its ID and assignments                           | SC-pc11 |
| `projectDelete`      | `org.projects:admin`                                         | Deny access at request and remove the project domain at purge                                      | SC-j4n9 |
| `restoreTenant`      | Owner or Admin with `organizations:restore`                  | Restore the current request before expiry with independent holds intact                            | SC-dr12 |
| Purge                | IAM scheduler with the current due claim                     | Remove dependents and release slots once                                                           | SC-dr13 |
| `roleCreate`         | `org.roles:write` and delegation                             | Create a unique custom role and its nonempty permission set together                               | SC-rc18 |
| `roleUpdate`         | `org.roles:write` and delegation of supplied permissions     | Update custom role metadata and permissions together without changing identity                     | SC-ru16 |
| `roleDelete`         | `org.roles:admin`                                            | Remove one custom role, its permissions and its assignments together                               | SC-rd15 |

#### SC-rb11 — The selected project cannot change organization authority

An actor with management rights in the selected project alone tries to invite a user to that project
and to create or delete a project. All three commands fail without changes. An organization member
with the required organization permissions can create and delete projects with or without a selected
project. Editing an existing project still requires that project to be selected.

### BR-rb02 — The verified actor and the live scope precede permission exceptions

Ordinary scope must exclude suspended tenants and targets at their deletion cutoff. A denied
selection must not become an owner exception. Restore must use current Ops authority. Purge must use
only a scheduler claim for the current request and lifecycle generation.

IAM must bind each user operation to an active, authenticated platform account. On first delivery
and retry, the actor and organization of a scoped command must match the verified context. A
recipient, `invitedBy` or `grantedBy` must never authenticate the actor. Before applying an owner
permission exception, IAM must verify the organization, domain, resource and action. Ordinary access
requires a ready, non-deleted organization and, for a project, a ready, non-deleted project of that
organization. Read selectors must normalize organization, project and role UUIDs before lookup and
coverage checks. Names and opaque user IDs must retain their original case. Direct authorization
commands must reject noncanonical UUIDs for these entities with `INVALID_INPUT` before reading the
target. A write must use `org` or `project:<lowercase-uuid>`. Permission alone must not establish
the existence of an object.

Role creation, update and deletion must reject service identities and mixed service and user
contexts. The user and organization recorded by the command must match the verified subject and
tenant on every entry. Only the verified subject may be recorded as the actor of a role event. When
a role's project disappears before the role can be updated or deleted, the command must report
`NOT_FOUND` for `roleId`, independent of the order in which the change was detected.

A historical project binding retained for cleanup cannot establish a live project domain for a role
or grant.

#### SC-rb12 — A previously valid context refers to a closed project

The project was deleted after the context was issued. Neither an owner nor an operator can use it to
authorize the old domain, read the project or grant a role there. An otherwise identical pending
project is also inaccessible. Neither attempt discloses a project profile.

#### SC-rb13 — The actor changes on redelivery

A command names the same recipient and organization as a completed grant but presents a different
subject under the original identity. IAM rejects the mismatch without disclosing the result or
changing access. Changing the organization under that identity also fails.

#### SC-rb29 — The actor of a role event matches the authorized actor

The command context identifies a different user or organization from the verified workflow, or
contains a service identity alongside a user identity. Role creation, update and deletion fail
before any write or event. A matching command attributes each actual change to its verified user.

#### SC-rb30 — UUID spelling has a single interpretation at each boundary

A read selects a project by name and an uppercase ID. A second read selects a role by upper- and
lowercase spellings of its ID. Both use the same canonical identities and return complete facts.
Direct writes using uppercase organization, project or role UUIDs return `INVALID_INPUT` for the
corresponding field before acquiring locks. A platform subject issued as a mixed-case string with no
hyphens keeps its exact spelling when an authorized command enters the queue.

#### SC-rb31 — A role loses its project while the command waits

An administrator updates or deletes a project role. The project closes before IAM acquires its lock.
Both operations return `NOT_FOUND` for `roleId`, just as they do when the project was already closed
at the initial lookup.

### BR-rb03 — Membership, ownership, assignment and operator status are independent

A proposal must convey no rights and must not consume capacity.

Membership must identify one user in one organization even without assignments. A ready organization
must have exactly one owner who is a member with the system `admin` role in `org`. A domain can have
at most one assignment per member. Operator status must confer neither membership nor ownership. An
organization role change, org access revocation or member removal must protect the owner and the
last system org admin even under concurrency. No such minimum applies to project admins.

If existing data lacks an owner, IAM must still protect the last system org admin. It must reject
ownership transfer, including a request that would otherwise be a no-op. A missing owner must never
authorize an owner-only operation or trigger automatic promotion of an administrator.

An operator assignment can have an end. After it the assignment remains as a record and must confer
no operator status.

#### SC-rb14 — An operator has no membership

An operator without membership cannot exercise tenant permissions or create a project there,
transfer ownership or delete the organization. The checks leave the membership list unchanged.

#### SC-rb15 — Competing operations on inconsistent membership data

An isolated organization has two system org admins and a missing owner record. Two authorized actors
concurrently demote one admin and remove the other. Once either change commits, the other must fail.
Replacing either operation with access revocation preserves at least one system org admin. An
operator, a project admin or a custom role with equivalent permissions cannot satisfy this minimum.
No operation creates or transfers ownership.

#### SC-s7rb — An operator sign-in does not grant organization access

A platform user completes the operator login. Its security record identifies the Ops surface without
a tenant. The login creates no membership, role assignment or authority over an organization.

### BR-rb04 — Effective permissions combine explicit grants in the target scope

IAM must use the registry including service contributions for system roles and the stored permission
set for a custom role. Casbin must apply the action hierarchy `admin`, `write`, `read` in descending
order. In a project, a system org admin must receive the union of the registry's explicit project
grants for that organization role and the user's direct grants in that project. An
`org.projects:read` check remains an independent way to read a project. Delegation must cover every
effective permission in every requested domain with the same or a stronger action. An owner
exception must never override an operation's self-modification or ownership restrictions.

#### SC-rb16 — A direct role does not narrow an organization grant

A non-owner org admin has no direct project role, then receives `viewer`. With the base registry
both states allow `project.profile:write` and deny `project.data:admin`. Granting a role that
requires the latter permission fails in both states.

#### SC-rb17 — A contributed permission and a direct permission can be delegated together

A registry contribution gives the system org admin role a new project permission. The actor also
holds `project.data:write` directly in project P. They can delegate a role requiring both grants in
P. The same delegation fails in project Q where the direct grant is absent.

### BR-rb05 — Refusals, conflicts and failures have distinct outcomes

A deadlock or an unavailable lock must keep its SQLSTATE across a durable step, including
invalidation, commit and replay. IAM must stop automatic retries for these errors. A network timeout
remains a transient infrastructure failure.

IAM must distinguish an invalid scope, a denied permission, a business conflict and an
infrastructure failure without exposing another tenant's state. An expected rejection must leave
business data, invalidation and audit unchanged. An unexpected failure must escape the operation
without a successful write checkpoint. Replaying a completed command must preserve its outcome
without repeating its effects. An Admin GraphQL field that a policy denies must answer with the code
`FORBIDDEN` and must not be reported as an internal failure.

#### SC-rb18 — Distinct causes have distinct results

A caller with sufficient delegation requests a role in a foreign project and receives the same safe
result as for a missing project. In a ready domain, insufficient member permissions yield a denial
and a different existing assignment yields a conflict. An unavailable policy store causes an
infrastructure error. None of these attempts creates an assignment or an audit event. A member who
reads the files of a project without the permission receives `FORBIDDEN`.

#### SC-rb32 — A tag update times out

A writer waits for a version row held by another transaction. The database lock timeout aborts the
entire write. Replaying the step preserves the lock failure and produces no new journal entry.

### BR-rb06 — User commands have stable business identities

Lifecycle commands must use a durable scoped key instead of a time window. A live caller may
retrieve only their own settled receipt even after selection closes. After purge the terminal
outcome replaces historical data while the digest still detects conflicts.

Transfer commands must bind the recipient and proposal to the caller identity.

Within the original verified identity and scope, a completed command must preserve historical IDs
and errors after loss of write permission. A fresh command must pass current broker and domain
checks. Reads of related objects must still apply current read permissions.

IAM must separate verified actors, instances, applicable tenant scopes, operations and normalized
inputs when resolving Admin command identity within the five-second window under BR-tw01.
Organization creation must use the creator and requested slug before an organization ID exists.
Profile edits must bind the verified account even if the request has a tenant selection. Project
creation must use the organization and requested identity. Role creation must use the organization,
domain and role name. An update or deletion must use the immutable ID of its target. Member and
ownership positions must retain their ordered place in the organization command. Reads must evaluate
the current request without replaying a command outcome.

#### SC-rb19 — Identical names do not collapse different roles or actors

Two authorized users submit the same custom role name in different projects. Each command creates
one distinct role. A repeat by the original actor in the same scope and window returns the original
result. A different actor requesting that same name in the first project encounters the name
conflict instead of receiving the first actor's result.

#### SC-m0r1 — Two creators request the same slug

Before tenant selection two accounts request the same organization name. They receive distinct
command identities. Only the successful creator receives the organization. A repeat by that creator
within the window resolves to the same creation regardless of the current selection.

### BR-rb07 — Writes apply only to the original object in its verified scope

Acceptance must serialize both ownership counts before locking the organization.

Organization cutoff must deny live use of application sessions and grants. Revocation and logout
must remain possible. Purge must remove the associated realms. A client secret rotation or a pending
token exchange must not restore authority in a closed application realm.

Closing an organization must serialize with membership, role, grant and permission writes. After
closure even a previously resolved reference must fail to change the catalog or assignments.

Replacing or revoking an assignment must match its organization, domain, user and assignment ID.
Removing a membership must match its organization, user and membership ID. Changing a role must
match its organization, domain and role ID. The role name, domain, organization and system status
must remain immutable. A mismatched identity, an unchanged value or a rollback must leave business
timestamps and cache versions unchanged. A successful transaction must invalidate only affected
scopes, once each.

#### SC-rb33 — A competing write observes the cutoff

An owner requests deletion while another session tries to change membership, ownership, a role or an
assignment. A command waiting on the request observes the committed cutoff and cannot write.
Rollback allows the original valid change. A later restore requires new live authorization for a
fresh command.

#### SC-rb20 — An old reference cannot mutate a new grant

A member loses a project assignment and later receives a new one in the same project. An attempt to
change or revoke the old assignment leaves the replacement and all other domains intact. The same
protection applies to the former membership after removal and a fresh invitation.

#### SC-rb21 — Equivalent permissions have no side effects

A manager submits the same metadata and permission pairs in reverse order. The role and its
permissions keep their timestamps, no audit event is sent and no cache version changes. Clearing the
nonempty set invalidates the organization once. Clearing it again leaves its version unchanged.

#### SC-rb22 — Transactional authorization stays private

An IAM transaction grants a member a role after a previous check denied access. A batch check in
that transaction sees the grant. After rollback, a new check still denies access. This holds both
with an empty authorization cache and with the preceding decision cached. A query that included the
uncommitted decision must also recompute it on retry, even within the same request.

### BR-rb08 — A decision uses one coherent view of its dependencies

IAM must evaluate each live single or batch request using one immutable authorization snapshot of a
ready organization and one fixed resource catalog. A lookup supplied with several identity keys must
match all of them. A missing account contributes no exception, assignment or administrator to the
result even when its membership survives. An unrequested dependency, invalid fact, unknown system
role, inconsistent relationship or failed policy load must interrupt the decision. A requested
missing account, role or project must never borrow a different identity or a previous result.

A read must accept only the literal `org` or `project:` followed by a UUID. Only hexadecimal letters
in that UUID are case-insensitive. A contract may default an omitted domain to `org`. A blank
domain, a wildcard or a different prefix must fail even for owners and operators. An issued claim
and a role write must use canonical lowercase domains.

#### SC-rb23 — Direct and context-bound permission checks have distinct scopes

A member has write access in Q and selects P. A direct check in Q succeeds while the issued context
for P cannot grant access in Q. The same check within P agrees with a live decision for every
registered tuple at issuance. Inactive projects remain readable. Changing only the case of the UUID
does not change the result. Uppercasing the prefix fails even for an owner who is also an operator.

#### SC-rb24 — An assignment and its permission change together

A role permits reading in P. A concurrent commit removes its only assignment and replaces the grant
with write access. An overlapping decision may see the former read permission or no assignment.
Neither a single check nor any position of a batch grants write access. The reverse transition
preserves the same guarantee. A rollback leaves all previous decisions intact.

#### SC-rb25 — The last administrator must be a live account

Two system administrators remain on an organization with no owner. One account is blocked while its
assignment survives. The blocked account cannot authorize access or qualify as a second
administrator. Removing the remaining administrator fails. A live administrator outside the original
request counts toward the minimum.

#### SC-rb26 — The authority to write changes during a lock wait

An initiator loses their role, a required permission or membership while a role update waits. An
update that still requires the lost permission fails without changing metadata, grants, audit or
cache versions. This also applies to an empty replacement. If the role update committed first,
revocation takes effect on subsequent decisions.

### BR-rb09 — Declared grants remain distinguishable from effective permissions

IAM must report the count of disabled grants when it encounters unknown resources, without including
subjects or role contents in diagnostics.

An authorized role read must return its immutable ID, scope, metadata and declared action sets. It
must preserve unassigned roles, empty permission sets and stored resource names. Inherited actions,
project projections and personal exceptions must not appear as declared actions. A missing display
name must fall back to the role name. Duplicate and mixed lookups must preserve the requested order,
exact identities and misses.

A well-formed custom grant for an unregistered resource must contribute no permission. IAM must
count the skipped grant for diagnostics and keep the other valid grants effective. IAM must reject
new assignments of incomplete roles and replacement lists containing unknown resources. Revocation,
metadata-only edits, explicit clearing and complete valid replacements must remain available.
Operators must review surviving assignments and stored grants before re-enabling a resource name.

#### SC-rb27 — An extension becomes unavailable

An assigned role contains two grants and one resource leaves the catalog. Only that grant stops
working. Another member in the same batch receives their usual decision. The administrator sees both
stored names, can edit the description without losing either entry and cannot delegate the role
until its permission set is repaired. An audit before re-registration identifies assignments that
would regain the permission.

#### SC-rb28 — A role lookup binds to an exact identity

A request asks for the same unassigned role twice, a missing role and an identically named role in a
sibling project. Both matches retain their own permissions and the missing result stays empty.
Deleting and recreating a role under its previous name cannot redirect an existing ID reference to
the replacement.
