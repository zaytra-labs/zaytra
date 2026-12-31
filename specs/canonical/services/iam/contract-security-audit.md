---
id: "s7ia"
type: contract
title: Durable IAM security evidence
status: verified
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/audit/contract-security-history]]"
  - "[[specs/canonical/services/iam/contract-operator-access]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
  - "[[specs/canonical/services/iam/contract-application-headless-auth]]"
  - "[[specs/canonical/services/audit/contract-platform-audit]]"
related_adrs:
  - "[[specs/docs/adrs/iam-security-audit]]"
api:
  - iam.securityTransactionStatus
implementation:
  - services/iam/migrations/domains/0700_identity/0704_identity__applied_commands.sql
  - services/iam/src/iam.nest-service.ts
  - services/iam/src/actions/index.ts
  - services/iam/src/iam.module.ts
  - services/iam/src/kernel/Kernel.ts
  - services/iam/src/services/ApplicationAuthAuditService.ts
  - packages/service-runtime/src/extensions/security-signals.ts
  - services/bootstrap/src/securitySignals.ts
  - packages/observability/src/metrics.ts
  - deploy/observability/security-alerts.yml
  - services/iam/src/services/ApplicationAuthAdminAuditPort.ts
  - services/iam/src/infrastructure/audit/BrokerApplicationAuthAuditAdapter.ts
  - services/iam/src/infrastructure/audit/securityTransaction.ts
  - services/iam/src/workflows/application-update/ApplicationUpdateWorkflow.ts
  - services/iam/src/api/http/application-auth/securityAudit.ts
  - services/iam/src/api/http/application-auth/applicationAuthHttpPlugin.ts
  - services/iam/src/api/http/application-auth/headless/ApplicationAuthHeadlessController.ts
  - services/iam/src/api/http/application-auth/account.ts
  - services/iam/src/api/http/platformEmail.ts
  - services/iam/src/api/http/server.ts
  - services/iam/src/api/graphql-ops/server.ts
  - services/iam/src/auth/auth.ts
  - services/iam/src/auth/authProofs.ts
  - services/iam/src/auth/AuthOperations.ts
  - services/iam/src/auth/accountCommands.ts
  - services/iam/src/auth/scopedDrizzleAdapter.ts
  - services/iam/src/auth/grantExchange.ts
  - services/iam/src/repositories/AuthAccountRepository.ts
  - services/iam/src/repositories/user/AuthUserRepository.ts
  - services/iam/src/services/ApplicationAuthAdminManagementService.ts
  - services/iam/src/services/ApplicationOAuthClientManagementService.ts
  - services/iam/src/services/ApplicationTokenValidationService.ts
  - services/iam/src/services/OperatorFacts.ts
  - services/iam/src/services/PlatformEmailVerification.ts
---

## Requirements

### BR-s7rd — Audit owns authentication history

IAM must require a durable acknowledgement from Audit before accepting authentication traffic. Only
Audit must store security history, including application administration. IAM must not keep a
separate journal. Log filtering and IAM restarts must not erase evidence. Operational logs must not
substitute for the Audit receipt. IAM must bound the wait for each receipt. It may retry a lost
transport acknowledgement once with the same event. A rejected payload, conflicting receipt or
denied caller must not trigger a retry.

#### SC-s7rd — Storage is unavailable during startup

The configured writer cannot insert a record. IAM refuses readiness. After access is restored,
startup succeeds without leaving a fictitious attempt. The health endpoint reports the same
availability. Legitimate writes can obtain a receipt even when IAM holds every connection in its own
pool. Changing or erasing history is rejected.

### BR-s7au — Attempt and outcome are distinct

IAM must record an attempt before processing an authentication operation. At most one terminal
result must reference it. IAM must distinguish denial, throttling, temporary unavailability and
unconfirmed outcomes. A provider challenge must not indicate completion of a sign-in. Successful
authentication must not assert admission to Ops. A public response that conceals a delivery failure
must preserve the actual failure in the journal.

#### SC-s7au — Four outcomes for a password step

An invalid password reaches the provider. A client limit and an unavailable limiter prevent two
other requests from reaching it. Each attempt has its own outcome and reason. A fourth attempt
interrupted before its outcome remains unknown.

#### SC-s7fa — Factor evidence after rotation

Enrollment and confirmation are separate operations. A subsequent Ops challenge, successful
authenticator verification and use of a backup code are distinguishable across replicas and key
rotation. Only successful consumption records a spent backup code.

### BR-s7sc — Evidence is scoped and contains no credentials

Application evidence must use the resolved realm and organization. Platform and Ops evidence must
omit tenant identifiers. A refusal before resolution must not claim tenant ownership. Attempts and
effects must use matching scope. Evidence must exclude raw subjects, addresses, tokens, cookies,
provider messages, credential material, user-supplied correlation IDs and request bodies.

#### SC-s7sc — Concurrent sign-ins in independent realms

A platform user and an application user submit the same address concurrently. Only the application
attempt identifies an organization. Correlation is independent of request headers. Neither attempt
discloses credentials or the other subject.

### BR-s7tx — A critical change requires prior evidence

IAM must obtain a durable Audit receipt for a security-sensitive grant, account change or
administrative mutation before its transaction can commit. Audit must treat the effect as pending
until IAM can confirm the database outcome. The request owner must report failures separately after
rollback. An already committed provider write must remain distinguishable from the final request
outcome. Existing domain evidence must retain a single owner on retries. A failed receipt must abort
the owning transaction even when the provider handles the error. Provider validation must release
its authorized read transaction before contacting the provider and report the check directly without
an outstanding change.

#### SC-s7tx — Audit cannot acknowledge a token rotation

Evidence cannot be recorded during a refresh. The grant remains unchanged, the failure is visible
and the client can use the original refresh credential after recovery.

#### SC-s7ef — A provider catches an unconfirmed change

A provider consumes a session or updates a verified address. Audit refuses the receipt. The session
and the account keep their original state even if the provider reports success. A later retry can
commit with a new receipt. Repeating a verification that changes no fields produces no extra effect.

#### SC-s7op — Missing operator evidence

An operator assignment would succeed without the corresponding command fact. The assignment and
bootstrap state roll back. A later successful command commits the fact once and recovery reuses it.

#### SC-s7uk — A provider write survives a lost result

A grant update commits but the final outcome cannot be recorded. IAM withholds credentials. Another
replica can confirm the transaction while the request outcome remains unknown. Recovery must not
repeat the exchange or infer delivery from the grant.

#### SC-s7ag — A rejected application update group

Audit acknowledges the planned changes. The second operation fails. The workflow records the first
as rolled back, the second as rejected and the remaining operations as skipped. Retrying delivery
uses the original identifiers. No administrative change is reported as committed.

### BR-s7rv — Revocation during a journal outage

An unavailable journal must prevent new authentication and privilege acquisition. Explicit logout,
session revocation and OAuth revocation must remain subject to normal authorization and must still
be possible while the journal is unavailable. IAM must signal the gap independently and must not
claim an unconfirmed change.

#### SC-s7rv — Emergency restriction

A client cannot refresh during a journal outage. The authenticated client can still revoke its
refresh family. After recovery the old credential remains invalid. A missing receipt at either end
of an authorized logout or session revocation leaves a reconciliation signal with the operation,
attempt, status and known affected count. An unauthorized caller cannot revoke a session.

### BR-s7sg — Loss of evidence raises an independent signal

A runtime that hosts IAM must publish the number of journal writes by phase and outcome and the
number of revocations without a record. The counters must exist before the first failure, so an
increase from zero is visible. They must contain no user, organization, session or attempt
identifiers. A failure to publish must not change the outcome of the operation. The delivered alert
rules must treat missing counters as an incident. They must also report slow handlers, full delivery
windows and new unknown outcomes of events, including those in the first minutes after a start.

#### SC-s7sg — The journal stops accepting records

Audit becomes unavailable. A sign-in is refused and a session is revoked. The failed writes and the
unrecorded revocation increase their counters, and the alerts name the on-call action. When the
runtime itself disappears, the alert about missing counters fires.
