# Security history operations

Use one scheduled job per installation. It compares service-owned read views, exports a narrow
projection of the existing Audit journals and writes a separate immutable report for each closed UTC
hour. It has no application credentials, workflow privileges or database writes. The Audit scheduler
still resolves IAM transaction outcomes. Keep it running.

## Prepare the installation

1. Deploy the four database migrations for IAM, Operations, Events and Audit with their matching
   services on fresh databases. Use the same stable workflow instance ID everywhere. Each set of
   database connections must refer to one installation. Never point an owner reader at a different
   installation or reuse an installation identity with a replacement database.
2. Agree on a retention period and the people allowed to approve changes. Private platform receipts
   have a 400-day local minimum. Allow additional time for outages, independent review and removal.
   Use an archive term long enough to keep the earliest versions protected through that review. A
   shorter term blocks local retirement as soon as protection expires. Assess the cost of retained
   S3 versions, requests, CloudTrail data events, independent log storage and the managed runner.
3. In a separate archive account, supply pre-existing, distinct roles for `DeliveryRole`,
   `ReviewerRole` and `RetirementRole`. Only a separate administrator should manage the stack,
   retention or trail. Use short-lived credentials and deny these three roles administration through
   their identity policies. For cross-account access also grant each role its matching bucket
   operations in the caller's account. Do not grant the service runtimes archive access.
4. Configure the external security team's `TrailBucket` for the chosen `AuditTrailName` and source
   ARN using the
   [CloudTrail bucket policy](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/create-s3-bucket-policy-for-cloudtrail.html).
   Deploy [archive.yml](archive.yml) with the roles, `Instance` and approved `RetentionDays`. The
   template retains the buckets, policies and trail on removal. Protect and monitor the external log
   destination independently, including policy edits, changes to Object Lock defaults, lifecycle
   rules, trail stops and delivery errors. Enable the trail before exporting real data.
5. The buckets use versioning, encryption,
   [S3 Object Lock in compliance mode](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html)
   and
   [conditional writes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes-enforce.html).
   A protected version cannot be shortened or removed before expiry. Changing the bucket default
   affects new versions. Review existing versions before increasing the configured minimum. No
   lifecycle rule deletes old versions automatically. Retained objects and the trail keep incurring
   charges after stack removal.

## Database access

Use the migration owner to apply [grants.sql](grants.sql) to the appropriate service database.
Supply four explicit flags, one true on each connection. In a shared development database several
flags can be true. Pre-create dedicated non-owner logins with no inherited application or schema
administration privileges. Grant connection rights independently. Repeat the reader grants for the
independent reviewer and the supervised retirement job, using separate login names. The Audit
runtime must be a non-owner. The table trigger rejects all updates, including those by the runtime
role with the column privilege required for row locks.

```sh
# PG* connection settings come from the deployment secret manager.
psql -X -v audit=true -v events=false -v iam=false -v operations=false \
  -v reader=history_delivery -v retirement=history_retirement -v runtime=audit_runtime \
  -f deploy/security-history/grants.sql
```

| Database   | Reader sees                   | Excluded                                                      |
| ---------- | ----------------------------- | ------------------------------------------------------------- |
| IAM        | `iam.applied_commands`        | Credentials, transaction contents and command results         |
| Operations | `operations.applied_commands` | Policy inputs, notices and raw results                        |
| Events     | `public.audit_publications`   | Transport bodies and redelivery rights                        |
| Audit      | `audit.security_history`      | Raw journal payloads, free text, session and user identifiers |

Only the retention login receives execution of `audit.retire_history`. Keep it outside the scheduled
job. Audit database logins, role and function grants, migration-owner use and retirement commands in
an independently controlled database activity log. The SQL function enforces receipt identity and
local expiry. It cannot verify S3 by itself. Limit that login to the reviewed retirement procedure.

## Schedule and configuration

Use a pinned release of this workspace with its dependencies, Node.js 22, Yarn, AWS CLI v2 with
`s3api put-object --if-none-match` support, GNU date, bash and jq. Use a single managed runner with
a synchronized UTC clock, private temporary storage and TLS-verified PostgreSQL connections. Do not
put credentials in command lines, images or the repository. Provide these variables at runtime.

| Setting                                          | Value                                                                              |
| ------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `HISTORY_INSTANCE`                               | Exact installation ID used by the four services                                    |
| `HISTORY_BUCKET`, `HISTORY_REPORT_BUCKET`        | Distinct stack outputs `EvidenceBucket` and `ReportBucket`                         |
| `HISTORY_BUCKET_OWNER`, `HISTORY_RETENTION_DAYS` | Archive account ID and approved minimum in whole days                              |
| `AWS_REGION`                                     | Region of the two buckets. The runner obtains its role from the workload identity. |
| `HISTORY_IAM_URL`, `HISTORY_OPERATIONS_URL`      | Dedicated read connections to the command owners                                   |
| `HISTORY_EVENTS_URL`, `HISTORY_AUDIT_URL`        | Dedicated read connections to the publication and journal views                    |
| `HISTORY_EXTERNAL_DIRECTORY`                     | Optional read-only inventory mount from an independent owner                       |
| `HISTORY_METRICS_DIR`                            | Node exporter textfile directory when overriding the packaged path                 |
| `HISTORY_RETENTION_URL`                          | Audit retirement login, injected only for the supervised retirement command        |

For a Linux runner, place the workspace in `/opt/zaytra`. Make the toolchain available on its
service PATH and provision a writable textfile directory for `zaytra-history`. Install the supplied
[service](zaytra-security-history.service) and [timer](zaytra-security-history.timer) under
`/etc/systemd/system`. Provision `/etc/zaytra/history.env` with root-only access. Reload systemd and
enable the timer. The [daily job](daily.sh) covers the previous UTC day at 02:00 UTC and revisits
earlier hours affected by late publications, acceptances or resolutions. With a custom metrics
directory change the unit's `ReadWritePaths` too. Configure the node exporter scrape job as
`zaytra-history` and load the [alert rules](../observability/security-history-alerts.yml). Route
critical pages to the on-call owner independently of this job. Log only the job's counts, time
ranges and safe error codes. Protect all reviewer output as private evidence.

The job accepts up to 100,000 rows per hour per reader and 128 MiB per object. A limit breach fails
the hour. Size the runner and review capacity before increasing a bound. Delivery appends missing
records in batches of at most 500. It rejects delete markers, mismatched contents, missing
checksums, invalid retention, partial version listings and unexpected keys. Acknowledgement requires
reading the protected version back. The two buckets use
`history/v1/<instance>/<hour>/<sha256>.json`.

## Coverage and independent inventory

IAM and Operations expose retained application facts for operator, ownership, lifecycle,
organization, project, policy and direct entitlement changes. The reader derives the same event ID
as Events from the original command, group, service and scope. No-op outcomes produce no
expectation. Initial provisioning that has no independent published-action receipt, and other
producers without a durable inventory, are covered starting at Events. Direct HTTP authentication,
denials and disclosures start at the private Audit journal. No reader can infer a missing action
before the first durable record without an independent inventory.

To cover those gaps, mount a trusted inventory at `<directory>/<instance>/<from>.json` for **each**
requested hour, including empty and late hours. Each item identifies a product event independently
known to have occurred. Use additional actions only. A repeated ID is reported as a duplicate.
Missing, invalid, oversized or wrong-window files fail the owner's coverage. Keep the original
GitHub, IdP and infrastructure logs with their respective owners. Store their mapping to the opaque
references in the independent review case. Never include access-bearing material, comments, names,
email addresses or raw logs.

```json
{
  "window": {
    "instance": "primary",
    "from": "2026-01-02T03:00:00.000Z",
    "to": "2026-01-02T04:00:00.000Z"
  },
  "actions": [
    {
      "kind": "disclosure",
      "source": "iam",
      "eventId": "c0e0b0e8-e62f-4ca9-8c47-4c80e6e13a24",
      "occurredAt": "2026-01-02T03:16:20.000Z"
    }
  ]
}
```

Use `events` for an Events fact, `iam` for an IAM security record and `disclosure` for a private
decision or read. An optional `digest` is the source's 64-character lowercase hex content digest.
Time fields require UTC and millisecond precision. An owner may also supply the original
`application` with a string `sequence` and numeric `positions`.

## Investigate a closed interval

Run from the repository root. Start is inclusive and end is exclusive. End defaults to one hour
after start. Submit one to 24 complete UTC hours per invocation. Run only one writer at a time. The
reviewer uses the read-only role. The last two read commands need only archive settings and role
credentials.

```sh
start=2026-01-02T03:00:00.000Z
end=2026-01-02T04:00:00.000Z
yarn workspace @zaytra/audit-service history export "$start" "$end"
yarn workspace @zaytra/audit-service history verify "$start" "$end"
yarn workspace @zaytra/audit-service history samples "$start"
yarn workspace @zaytra/audit-service history inspect "$start" "$event_id"
```

Select a role change (including `memberRoleChange`), a refusal and a session or grant revocation.
Use `inspect` to trace each ID through action, publication where applicable, acceptance, version,
delivery and prior exceptions. Use attempt or parent references for related effects and resolutions.
Compare with the independently retained request or approval. Keep the protected version IDs,
timestamps and external case reference with the review. Raw identities remain with the owner. A
tenant-visible instance change has one private receipt with a linked, redacted tenant summary. The
normal organization and project permission checks still govern product history.

- Treat a missing heartbeat, failed job, unavailable input, unknown outcome, duplicate, mismatch or
  missing receipt as an incident. A late capture alone is a warning. Investigate time drift and
  delayed consumers. Restore the affected dependency and repeat the original interval. A missed day
  must be run explicitly for every missing UTC date, including days before a timer restart.
- For a source gap, have the command owner recover the existing durable publication step. For a
  failed Events delivery the authorized Events owner can use `public.redeliver_audit_fact` with the
  original scope, ID and incident reason. Never repeat a business mutation or manufacture a missing
  success. For archive loss, rerun `export`. Existing protected entries are never replaced.
- If the report store or runner itself fails, preserve the independent scheduler failure log and
  incident record. No report can be assumed present. Repeat delivery and require a successful
  `verify` using both buckets and the original source coverage.
- After the entire private hour expires, with approval, run
  `yarn workspace @zaytra/audit-service history retire "$start"` using the isolated retirement role
  and login. The command performs a fresh read of all inputs and requires the latest protected
  report to match. It addresses only the expired private rows by exact identity and digest. A late
  arrival or a tenant row is never covered by a blanket time predicate. Retire in chronological
  order. After retirement, review historical evidence with `samples` and `inspect`. Live `verify`
  expects local rows to still exist. Without supervised retirement private history continues to
  grow. Monitor storage, including during an archive outage.
