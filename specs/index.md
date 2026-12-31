---
id: x3m7
type: index
title: Zaytra executable specifications
---

# Zaytra executable specifications

This vault is the normative graph of the behaviour of Zaytra products and services.

## Known issues

[[specs/canonical/known-issues/index|Known issues]] composes as `kisu`. Each issue describes the
expected behaviour and a regression scenario. Follow `related` in either direction between an
issue and the affected workflows. A review finding alone carries no test status.

A static review identified two risks in Media deletion.

- [[specs/canonical/services/media/known-issue-gc-starvation|P1 · Repeated publication failures can consume every GC batch]].
  Each run starts with the same pending receipts, leaving trash and expired files unprocessed.
- [[specs/canonical/services/media/known-issue-delete-deadline|P2 · A lock wait can exhaust the deadline before storage authorization]].
  The worker can block restore until recovery even though it never sends a delete request.

## SOC 2 readiness

[[specs/canonical/shared/soc2-ready/index|All S01-S21 requirements and the related service contracts]]
compose as `soc2`. A requirement describes the intended control. Verification and evidence of
execution belong to the actual release and installation.

- Product controls cover [[specs/canonical/shared/soc2-ready/s05-authentication|authentication]],
  [[specs/canonical/shared/soc2-ready/s07-iam-security-audit|IAM evidence]] and
  [[specs/canonical/shared/soc2-ready/s08-audit-security-history|security history]].
- The tags `product`, `delivery`, `operations` and `governance` identify responsibility.
  [[specs/canonical/shared/soc2-ready/s21-evidence|Readiness decisions]] distinguish the published
  profile, the service at a date and continuing operation over a period.

## Services

- [[specs/canonical/services/apps/index|Apps service]]
- [[specs/canonical/services/audit/index|Audit service]]
- [[specs/canonical/services/bootstrap/index|Bootstrap service]]
- [[specs/canonical/services/events/index|Events service]]
- [[specs/canonical/services/iam/index|IAM service]]
- [[specs/canonical/services/media/index|Media service]]
- [[specs/canonical/services/notifications/index|Notifications service]]
- [[specs/canonical/services/operations/index|Operations service]]
- [[specs/canonical/services/workflow-control/index|Workflow control service]]

## Apps

- [[specs/canonical/apps/zaytra-smtp/index|SMTP App]]
- [[specs/canonical/apps/test-twilio/index|Test Twilio App]]

## Shared documentation

- [[specs/docs/architecture/executable-specifications|How executable specifications work]]
- [[specs/docs/index|Documentation overview]]
- [[specs/docs/architecture/service-structure|Zaytra architecture]]
- [[specs/docs/adrs/decisions|Architecture decisions]]
- [[specs/docs/patterns/script|Script business logic pattern]]
- [[specs/docs/packages/workflow-runtime/index|DBOS]]

## Reusable specifications

- [[specs/canonical/shared/admin-query-resolver|Shared contract for Admin API query resolvers]]
- [[specs/canonical/shared/durable-workflow|Shared contract for a durable workflow]]
- [[specs/canonical/shared/mutation-atomicity|Mutation atomicity]]
- [[specs/canonical/shared/tenant-isolation|Tenant isolation]]
- [[specs/canonical/shared/durable-mutation|Composite specification for durable mutations]]

## Link model

```text
service → feature → business rule → scenario → executable test
            |                         |
            +→ dependency             +→ invariant
            +→ ADR
```

Canonical specifications may recursively include shared specs and libraries. Composition produces a
read-only effective view; ownership stays with the source specification.

Open the repository root as an Obsidian vault to browse specifications, ADRs and backlinks in a
single graph. The ID is the stable machine identity; paths and titles may change.

## Naming

| Element       | Template        | Example   |
| ------------- | --------------- | --------- |
| Specification | `<short-id>`    | `h4w9`    |
| Business rule | `BR-<short-id>` | `BR-z6p3` |
| Scenario      | `SC-<short-id>` | `SC-u8c4` |

Frontmatter fields are defined in [[specs/schema/spec.schema.json]].

## Scenario format

A scenario keeps a stable `SC-<short-id>` ID for traceability to tests. Its body is written as plain
English prose: it describes the initial situation, the action and the observable result:

```markdown
#### SC-u8c4 — Successful invitation

An administrator runs `memberInvite` for a user who has no membership in the project. As a result,
an invitation in the `PENDING` state is created.
```

Gherkin steps `GIVEN`, `WHEN`, `THEN`, `AND` and `BUT` are not used in specifications.
