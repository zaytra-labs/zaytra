---
title: IAM security event ownership and recovery
status: accepted
related:
  - specs/canonical/services/iam/contract-security-audit
  - specs/canonical/services/audit/contract-platform-audit
  - specs/docs/adrs/iam-authentication-storage
  - specs/docs/adrs/iam-headless-application-auth
  - specs/docs/architecture/service-boundaries
  - specs/docs/architecture/event-dispatch
---

# IAM security event ownership and recovery

## Ownership

Audit owns the only security history. Authentication and application administration share
`audit.platform_audit_entries` with privileged disclosures and private aggregate facts. A separate
payload and action ID namespace distinguish their contracts. The existing immutable rows, restricted
deletion and 400-day retention policy apply. An application identifier does not expose a record
through the tenant activity API.

IAM owns authentication decisions and its business transactions. Its two audit ports use the same
broker adapter. Only direct IAM calls can submit security events. Audit derives the installation
from the workflow registry and rejects a different instance, malformed scope, unknown fields, a
changed payload under an existing ID or a second result. An acknowledgement is issued after the
Audit transaction commits. IAM retries a transient transport failure once with the same ID and
payload within a three-second total budget. A malformed receipt, conflict or denial stops
immediately. The action does not retry the original operation.

The Audit writer owns a separate pool of up to four connections per process. Reserve this capacity
when sizing PostgreSQL. A caller holding the last shared IAM connection can still obtain a receipt.
Checkout is bounded to 500 ms. Each broker call carries an absolute deadline. The writer checks it
after checkout and before commit. A timeout can still hide a committed write, so retries use the
original event ID.

Install the Audit foundation migrations on a fresh development database. The former IAM
administration table is absent from the source schema. No runtime job copies or drops prior data.
Start Audit with its API and scheduler roles. IAM checks writability after broker registration and
before opening the API listener. The health endpoint repeats the check. The probe inserts a start
and a result through the real repository and rolls back. Database roles for the API must not own
schema objects or be able to disable retention protections.

## Attempt and result

The HTTP owner writes a start before a recognized operation. It records a separate result before
sending the response, after a failed business transaction has unwound. The server chooses the
attempt ID. Rejection before realm resolution records only the entry surface and a failure category.
Discovery, JWKS, preflight and ordinary internal authorization checks do not record successful
logins.

The Better Auth before hook marks provider entry. The after hook can supply the actor. A provider
result can refine the public status, including a delivery failure concealed by a generic password
recovery response. A provisional session can be created and removed in a single password step. A
factor challenge and an Ops admission are independent decisions. No additional Better Auth audit
collector receives these events.

## Transactions and recovery

IAM and Audit use independent transactions. IAM never writes another service's schema. For direct
changes, before a critical transaction can commit, IAM obtains its PostgreSQL top-level transaction
ID and the existing platform realm ID. Audit persists a pending change with that reference. Failure
to obtain the acknowledgement aborts the IAM mutation. An acknowledgement proves that Audit stored
the pending change. It cannot prove the IAM commit.

The Audit scheduler uses `iam.securityTransactionStatus` to ask IAM about batches of pending
changes. Only Audit can invoke the action. IAM checks the installation and the platform realm, then
looks up recent transaction outcomes using PostgreSQL
[transaction information functions](https://www.postgresql.org/docs/18/functions-info.html#FUNCTIONS-PG-SNAPSHOT).
An in-progress transaction stays pending. A confirmed commit or abort gets a separate immutable
resolution. An expired transaction status or mismatched realm yields an unknown outcome. Concurrent
passes use the same resolution ID. A transport outage leaves the evidence available for a later
pass. No delivery queue, user action replay or mutable receipt is involved.

A session advisory lock admits one scheduler per installation. The scheduler pages by
`(recorded_at, action_id)` and limits the scan before checking for resolutions. The live cursor
advances by scanned entries, including pages entirely in progress. It revisits those ranges
separately. Each tick also scans older history backwards from the startup boundary until it reaches
the oldest retained entry. A restart rebuilds the cursors from the same journal. The writer
timestamps inserts with the database clock and limits transactions to four seconds. The scan leaves
a five-second margin for commits. Each status lookup has a two-second deadline.

Provider validation reads an authorized configuration revision in a short IAM transaction. The
external request and its direct administrative receipt happen after that transaction closes. A
service-linked application change requires direct action provenance. A nested event delivery cannot
act as a direct IAM writer.

A reference identifies the entire top-level transaction. A critical operation must propagate its
rollback to that boundary. Do not isolate a recorded change in a savepoint that can roll back
independently. Keep the instance ID stable across replicas. After a point-in-time restore or a
database fork, separate the new history with a fresh installation ID before resuming reconciliation.
Never use a reused transaction ID as proof.

Application updates use their existing DBOS command result. A durable side effect records an attempt
in Audit for each operation before the group runs. The transactional step stores the applied fields
with the business result and makes no Audit calls. A rejected group rolls back as a unit and
checkpoints the refusal separately. A subsequent side effect submits the outcomes, distinguishing
applied, rejected, rolled-back and skipped operations. The command ID and operation position
determine the receipt IDs across recovery. The Audit journal keeps the attempt open if delivery is
interrupted. The DBOS checkpoint supplies the outcome on recovery without replaying the change.

| Decision or change                                                         | Evidence                                           | Independent comparison                         |
| -------------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------- |
| Password, OTP, social, factor setup and recovery                           | Start and request result with channel and reason   | Provider changes and delivery history          |
| Identity, session, password, account, verification and backup code changes | Pending change and resolution                      | Live account and session state                 |
| OAuth exchange or rotation                                                 | Grant change and separate request result           | Grant and refresh lineage                      |
| Logout, session and OAuth revocation                                       | Request result and affected count when known       | Live session and grant state                   |
| Operator setup and admission                                               | Request outcome                                    | Operator command receipt and assignment        |
| Applied operator changes, roles, membership, ownership and projects        | Existing command results and application positions | Private Events facts and Audit history         |
| Privileged list access and denials                                         | Platform disclosure receipt                        | Operator identity and original request context |
| Realm, provider and OAuth client administration                            | Private administrative change or rejection         | Configuration revisions and client status      |

An applied operator command requires its existing transactional fact. DBOS delivers the fact through
Events. Login instrumentation never duplicates that domain event. Independent archive export and
completeness reporting are separate controls.

## Investigation

Use a restricted read-only Audit connection. Bind the installation and a closed interval, allowing
for in-flight requests at its end.

```sql
SELECT a.attempt_id, a.started_at, a.mode, a.action, a.reason,
       e.action AS change, e.outcome AS transaction_outcome
FROM audit.iam_security_attempts a
LEFT JOIN audit.iam_security_changes e USING (instance_id, attempt_id)
WHERE a.instance_id = $1 AND a.started_at >= $2 AND a.started_at < $3
  AND a.outcome = 'unknown'
ORDER BY a.started_at, a.attempt_id;
```

An absent result stays unknown even when a provider transaction committed. Inspect unresolved
changes in `audit.iam_security_changes` by event ID or administrative request reference. Reconcile
promptly while PostgreSQL retains the status. Compare current state and independent operational
evidence before deciding whether authority remains active. Never repeat a login, exchange or
administrative action to resolve a missing result.

Actor and client references for authentication are keyed to the resolved realm and key version.
Administration uses one-way references for the actor, target and incoming request ID. The journal
excludes raw request bodies, URLs, credentials, cookies, OTPs, recovery material, provider messages
and IP addresses. Ordinary Pino redaction stays enabled.

## Failure handling

If Audit becomes unavailable, IAM blocks new authentication and context issuance. If a separate
provider transaction already committed but the final receipt is lost, IAM withholds credentials and
redirects. Investigate the unknown result without inferring delivery.

Explicit OAuth revocation, logout and account session revocation remain available with their
original authorization, scope and freshness checks. IAM emits an independent error signal. On-call
staff record the affected interval, use the approved independent channel if IAM is unavailable,
confirm actual grant and session state, and reconcile missing revocation records. An idempotent
public response alone does not confirm revocation.

## Independent delivery and review

The managed export reads service-owned views over existing receipts. It reconciles the owner
inventory, Events, Audit and independently protected versions over closed UTC hours. Direct
security events begin in the private Audit journal. External action inventories can make missing
source events observable. An absent inventory is a limit on the evidence a reviewer may claim.
A linked tenant summary remains distinct from the private projection and shares its event ID.
Neither journal acts as a queue.

The scheduler continues to resolve IAM outcomes. Private retention now requires a separate
administrator, local expiry, a matching protected assessment and renewed archive confirmation.
The [operations runbook](../../../deploy/security-history/README.md) defines access, scheduling,
external activity logging, outage response and the independent review procedure.
