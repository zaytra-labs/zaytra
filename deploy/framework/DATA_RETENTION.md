# Data classes, retention and deletion

This is the default register of a Zaytra installation. Before the first production deploy, copy it
into the environment's records, name a person for every owner role, approve the terms and add the
stores of your own services and Apps. Review it every year and after each new store or provider.

"Automatic" means that Zaytra deletes the data itself. For every other term the operator configures
the provider or runs a reviewed procedure.

## Primary data

| Data class                                   | Owner role          | Purpose                      | Readers                                              | Location                                                               | Term starts at                               | Term and deletion                                                                                                                |
| -------------------------------------------- | ------------------- | ---------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Tenant profile, roles, members, applications | Identity            | Access and administration    | Members with a grant, operators                      | Business database, `iam`                                               | Deletion request                             | 30 days in which it can be restored, then automatic purge. The organization handle stays reserved                                |
| Platform accounts                            | Identity            | Sign-in                      | The account owner, operators                         | Business database, `iam`                                               | Closing the account                          | Reviewed deletion. An account that owns an organization first transfers or deletes it                                            |
| Users of customer applications               | Identity            | Sign-in to the application   | The user, application administrators                 | Business database, `iam`                                               | Deletion by an administrator or tenant purge | Immediately on deletion                                                                                                          |
| Codes, tickets, contexts and OAuth grants    | Identity            | Sign-in                      | IAM only                                             | Business database, `iam`                                               | Expiry                                       | 24 hours after expiry, automatic                                                                                                 |
| Files                                        | Media               | Product content              | Members with a grant                                 | Media bucket and `media` schema                                        | Deletion of the file                         | 30 days in the trash, then automatic. A tenant purge deletes files before it completes                                           |
| App secrets                                  | Apps                | Access to external providers | The App runtime                                      | Business database, `apps`, encrypted                                   | Uninstalling or withdrawing the App          | Immediately. Revoke the credential at the provider too                                                                           |
| Notification addresses and message text      | Notifications       | Delivery and support         | Project members with a grant                         | Business database, `notifications`, addresses and event data encrypted | Creation                                     | Event data and addresses 30 days, rendered text 24 hours, or the periods of the definition, automatic. The delivery status stays |
| Billing records                              | Finance             | Accounting                   | Billing administrators, operators                    | Business database, `billing`                                           | End of the financial year                    | Set by accounting law. No automatic deletion                                                                                     |
| Domain events                                | Events              | Delivery between services    | Platform operations                                  | Business database, `public.domain_events`                              | Event time                                   | 90 days, automatic. An undelivered Audit fact stays until its delivery                                                           |
| Failed deliveries                            | Events              | Repair                       | Platform operations                                  | Business database, `public.dead_letter_queue`                          | First failure                                | 30 days, automatic. An unresolved Audit fact stays                                                                               |
| Workflow inputs, steps and results           | Platform operations | Recovery of started work     | Platform operations. Ops shows a redacted projection | DBOS database, `dbos`                                                  | Completion                                   | `workflows.history_retention_seconds`, 1 hour by default, automatic. Unfinished work stays                                       |

## Evidence

| Data class                              | Owner role | Purpose                    | Readers                                | Location                          | Term and deletion                                                                                             |
| --------------------------------------- | ---------- | -------------------------- | -------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Tenant change history                   | Audit      | History for the tenant     | Members with an Audit grant            | Business database, `audit`        | No automatic deletion. See [Open terms](#open-terms)                                                          |
| Private platform and security journal   | Security   | Investigation and evidence | Operators, security reviewers          | Business database, `audit`        | At least 400 days. Then supervised retirement after the archive is confirmed                                  |
| Protected archive and its reports       | Security   | Independent evidence       | Reviewer role only                     | Two buckets in a separate account | `RetentionDays` of the archive stack. Nobody can shorten it. Delete expired versions after an approved review |
| Access log of the archive               | Security   | Control of the archive     | Security team                          | External `TrailBucket`            | Not shorter than the archive                                                                                  |
| Release evidence, SBOM and scan results | Release    | Origin of the software     | Everyone, scan results for maintainers | GitHub releases and workflow runs | Evidence and SBOM stay with the release. Scan results 90 days                                                 |

## Copies

A deletion in the primary store does not reach these copies at once. The longest term in this table
is the time after which a deleted record is really gone.

| Copy                                      | Owner role          | Default term           | Deletion                                                                                      |
| ----------------------------------------- | ------------------- | ---------------------- | --------------------------------------------------------------------------------------------- |
| Database backups and PITR logs            | Platform operations | 35 days                | Expiry at the provider. A restore repeats later deletions, see [RECOVERY.md](RECOVERY.md)     |
| Database replicas                         | Platform operations | None                   | Follow the primary database                                                                   |
| Non-current versions in the media bucket  | Platform operations | 35 days                | Lifecycle rule of the bucket, including expired delete markers and incomplete uploads         |
| Logs in Loki, traces and errors in Sentry | Platform operations | 30 days                | Retention setting of the provider. Keep `observability.detail: redacted` with real data       |
| Metrics                                   | Platform operations | 13 months              | Retention setting of the provider. Labels have no personal data                               |
| Exports made for a support case           | The requester       | Until the case closes  | The requester deletes the export and records it in the case                                   |
| Data at email, SMS and payment providers  | Owner of the App    | Contract with provider | Deletion request to the provider. The `data` field of the App approval names what it receives |

Keep the term of backups and of object versions equal. Otherwise a restored database can refer to
files that no longer exist.

## Open terms

Zaytra does not delete tenant change history on its own, also after a tenant purge. Until it does,
the owner of the installation has two choices.

- Accept the unlimited term, and state it in the privacy notice and in customer contracts.
- Approve a term and delete older rows with a reviewed database procedure. Test it on a restored
  copy first. Never delete the private platform journal this way.

## Legal hold

A hold stops deletion of named records. The security owner and the legal owner approve it together.
Its record has the scope, the reason, the approvers, the start and a review date within 90 days.

- To hold a tenant, restore a pending deletion request before its deadline and add an operator hold.
  After the deadline the purge cannot be stopped.
- To hold a database state, keep a named snapshot in a restricted account and exclude it from
  expiry.
- To hold files, copy the versions into a restricted bucket.
- Remove these copies when the hold ends and record the removal.

## Proof of deletion

A timestamp alone does not prove a deletion. To answer a deletion request, collect these facts.

1. The request ID, the cutoff and `PURGED` for a tenant, or the result of the reviewed deletion.
2. A search by identifier in the services that kept data of the tenant, with no result other than
   the evidence that this register allows.
3. The date on which the last backup and the last object version from before the deletion expire.
4. The confirmation of each external provider that received the data.
5. The active holds and their review dates.
