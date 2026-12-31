# Recovering an installation

Use this runbook after the loss or corruption of a database, a bucket or the whole cluster. It
restores a consistent system before any external effect starts again. For a leaked key start with
[KEY_ROTATION.md](KEY_ROTATION.md).

## Interrupted executors

DBOS recovers pending runs when the owning executor restarts. A healthy replica does not take over
another slot's in-flight work. For a process failure with intact storage, use these steps.

1. Find the affected runtime, slot, application version and pending workflow IDs in the operator
   view or logs. Stop the old process and confirm it cannot resume before reusing its slot.
2. Restart the same build with the same configuration, workflow database and business database. Keep
   the runtime name and `ZAYTRA_EXECUTOR_SLOT` (or `global.instance` when unset). Each concurrent
   replica of a runtime needs a distinct slot. Swarm supplies the replica slot. Keep
   `workflows.execution_version` and any `ZAYTRA_EXECUTION_VERSION` override unchanged.
3. Check that the recorded IDs resume and finish. Reconcile uncertain external effects with the
   provider before retrying them. Do not start a replacement workflow for an in-flight command.
4. Before removing a slot or upgrading its application version, drain it and resolve pending runs.
   Retain the previous image and configuration until the old version has no work left.

The remaining sections cover loss or corruption of storage.

## Objectives

The service owner approves these values before production. A target counts only after a rehearsal
has measured it.

| Resource                                                    | RPO       | RTO                      | Needs                                                       |
| ----------------------------------------------------------- | --------- | ------------------------ | ----------------------------------------------------------- |
| Business database                                           | 5 minutes | 4 hours                  | PITR, daily snapshots, 35 days, a copy in another account   |
| DBOS database                                               | 5 minutes | 4 hours                  | The same settings and term as the business database         |
| Media bucket                                                | 1 hour    | 8 hours                  | Versioning and replication, the same term as the databases  |
| Secrets and retained old keys                               | 0         | 1 hour                   | An export of the secret store that needs two people to open |
| Generated bundle, runtime image digest, environment profile | 0         | 1 hour                   | A registry copy and the reviewed bundle of every release    |
| Protected security archive                                  | 26 hours  | Not needed for operation | The daily export                                            |

## Roles

- The incident commander decides on the restore point, on each stage and on the return of traffic.
- The database, application and security owners each do their part and record it.
- A second person confirms every stage. One person must not both restore data and approve the
  opening.

## 1. Stop and preserve

1. Record the time, the symptoms and the last known good moment.
2. Close the public hostnames in the Tunnel. Scale the workers and the monolith to zero. Work that
   is still running can change external systems.
3. Do not delete the damaged databases, volumes and logs. Take a snapshot of them for the
   investigation.
4. Choose the restore point `T`: the latest moment before the damage.

## 2. Restore in isolation

1. Create new database instances and a separate network with no way out to email, SMS, payment,
   webhook and other providers. Allow only the databases, the bucket, the rate limiter and
   monitoring.
2. Restore the business database to `T`.
3. Restore the DBOS database to the same `T`. If this is not possible, record the difference.
   Section 4 handles the work inside it.
4. Restore the object versions that existed at `T`. Never restore over the original bucket.
5. Use the image digest and the bundle that ran at `T`. Compare the migrations in the database with
   those in the image. Upgrade only after the recovery is complete.
6. Supply the keys that were active at `T`, including retired IAM and Apps keys. IAM does not start
   without a key that a stored record needs.

## 3. Restore the restrictions

A restore brings back access and data that were removed after `T`. Find these changes before anyone
can sign in. Use the protected archive, the Audit export, the damaged database if it is readable,
and the records of the ticket system and the identity provider.

- [ ] Repeat removals of members, role changes, blocks and organization holds.
- [ ] Repeat revocations of operator assignments. Expired assignments stay expired.
- [ ] End all sessions. Replace the cookie keys of Admin and Ops without an overlap, and rotate the
      IAM root key with `--end-application-sessions`.
- [ ] Revoke App secrets that were withdrawn after `T`. Check `withdrawn` and `approval` in the
      configuration.
- [ ] Repeat deletion requests and file deletions made after `T`. A tenant that was purged after `T`
      is purged again when its deadline has passed. Confirm that before opening.
- [ ] Check that every credential replaced after `T` has its new value.

## 4. Account for unfinished work

External effects are not part of a database restore. Compare what the databases say with what the
providers did between `T` and the stop.

| Situation                                             | Risk                                    | Action                                                                                       |
| ----------------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------- |
| The business database is older than the DBOS database | A finished step has no data             | Treat every workflow that changed after the business restore point as uncertain              |
| The DBOS database is older than the business database | A workflow repeats a step               | Database steps are not repeated. Compare external steps with the provider by idempotency key |
| Both are at `T`                                       | Effects after `T` are unknown to Zaytra | Import or compensate payments, and list the messages that were already sent                  |
| An event was published after `T`                      | A subscriber outside Zaytra has seen it | Tell the subscriber the restore point. It drops events that no longer exist                  |

Withhold uncertain work: keep the workers stopped until the owner of each integration has decided to
repeat, complete or cancel it. Record each decision with the workflow ID and the provider receipt.
Do not edit DBOS tables to skip a step.

Then compare files with the bucket. A file record without an object is a loss to report. An object
without a record can be deleted after the investigation.

## 5. Open in stages

Continue only when the previous stage has been stable for the agreed time.

1. **Private reads.** Start IAM, Audit and the gateway for the recovery team. Check sign-in with a
   second factor, one tenant, its roles and its history. Check that a user of another tenant is
   refused.
2. **Private writes.** Run one reversible change. Check its Audit record.
3. **Queues.** Allow access to the providers for one integration at a time, then start the aggregate
   workers and the background workers. Watch the delay of events, the failed deliveries and the rate
   of messages.
4. **Public traffic.** Open the hostnames. Keep the maintenance banner until the reconciliation
   ends.
5. **Security history.** Run the export and the verification for every hour since `T`. The hours
   between `T` and the stop have records in the archive that the restored database does not have.
   Keep that difference as evidence and do not remove it.

Go back to the previous stage on wrong data, a repeated external effect or access that should not
exist.

## 6. Close

Record these facts and have the service owner sign them.

| Field                      | Value |
| -------------------------- | ----- |
| Cause and restore points   |       |
| Measured data loss         |       |
| Time to each stage         |       |
| Uncertain work, decisions  |       |
| Restrictions repeated      |       |
| Files lost or left over    |       |
| Corrections and owners     |       |
| Date of the next rehearsal |       |

Inform customers and authorities if data was lost or disclosed. The security owner decides on that.

## Rehearsal

Rehearse at least twice a year, before the first production deploy and after a change of the storage
or of the topology. Use a copy in an isolated account and delete it afterwards, as it has real data.

1. Restore the business and the DBOS database to two different moments.
2. Before the restore, revoke a session, remove a member and delete a file, so that section 3 has
   something to find.
3. Include one workflow that called a test provider after the restore point.
4. Do all six sections and fill in the record. Compare the measured values with the objectives.
5. Give every deviation an owner and a date. Repeat the failed part.

A backup that has never been restored does not count as a backup.
