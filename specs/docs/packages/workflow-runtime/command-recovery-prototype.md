# Command result recovery prototype

This work belongs to R0 of the CSV import plan. The runtime uses a fork of the DBOS SDK and
`@dbos-inc/drizzle-datasource`. The integration run on 2026-09-10 used DBOS SDK `4.23.6` and
`@dbos-inc/postgres-datasource` `4.23.6` (later removed from the fork), PostgreSQL 18.4 and Node
22.22.0: 6 scenarios passed in 34.6 s. Load acceptance remains a separate check.

## Runtime limitation confirmed by reading the code

In `system_database.js`, method `resumeWorkflows`, the update excludes the SUCCESS and ERROR
statuses. Therefore `resumeWorkflow` and a repeated `getResult` of a terminal ERROR do not recover
effects. `forkWorkflow` creates a new workflow identity; using the current `DBOS.workflowID` to
re-issue an old event changes its identity. Such a fork must not be wired in as ready-made command
recovery.

## Prototype contract

`packages/workflow-runtime/src/recovery/contracts.ts` separates the immutable command identity, the
atomic group, source positions, author, application order and the verified current recoveryContext.
The result is applied, provably not applied, or unknown. A no-op is complete and does not allow a
repeated write. Ordering metadata is not a condition for admitting the next command.

The isolated integration prototype uses a real PostgreSQL datasource and DBOS:

1. The write and the receipt are committed by a single `runTransactionalStep`.
2. A separate effects workflow receives the original receipt and a stable semantic event ID.
3. On ERROR the owner obtains the receipt through an authorized request; the original and the child
   process must both be in a confirmed ERROR. CANCELLED and RETRIES_EXCEEDED are not considered
   proof that no late work exists.
4. A new registered recovery workflow is serialized in a queue per original command. It invokes only
   the receipt's effects and preserves the event identity and the historical author.
5. The historical consumer deduplicates the fact. The current-state consumer reads the actual state
   within its own serialization, including a late creation event after a deletion.

`e2e/tests/dbos-runtime/command-recovery.spec.ts` models owners on isolated tables with the
`recovery_prototype_` prefix and is not considered an integration of the production services,
Events, Audit or Media. It runs only against a separate test database via
`DBOS_RECOVERY_TEST_DATABASE_URL`. A missing variable means the test is skipped, not that R0 is
accepted.

## Running the integration prototype

The scenarios use Playwright as an API/integration runner; browser/page fixtures are not used.
`e2e/playwright.dbos.config.mjs` contains no webServer and does not start services. Package unit
tests are not run. Before the run the packages must be built with `yarn zaytra build --packages`.

Create a separate database named `csv_import_r0_*` in the test PostgreSQL and set
`DBOS_RECOVERY_TEST_DATABASE_URL`. A name check before connecting prevents accidental use of a
regular service database. From `e2e/`, run the test with the dedicated configuration:

```sh
NODE_OPTIONS=--experimental-transform-types E2E_START_SERVERS=false \
  yarn test tests/dbos-runtime/command-recovery.spec.ts --config playwright.dbos.config.mjs --workers 1
```

The confirmed run used Node 22.22.0. A run with the installed Playwright 1.51.1 and Node 24.14.1
hung before executing the scenarios; both such processes were stopped. The runtime compatibility
cause has not been established separately. Only isolated tables and DBOS system data remain in the
test; the services' working databases are not touched.

Verified: loss of the caller's handle and a retry with the same identity; three terminal failures
before publication, after publication and in a handler; A → B → recovery A with two recovery
requests; late creation after deletion; refusal of recovery from another project or without current
permissions. Loss of a network response and a crash of a separate process have not yet been
reproduced.

## Transactional path of the real Events

`EventEmitWorkflow.stepPersistEvent` uses `EventsTransactionalStep` and `PersistEventScript`. The
Nest factory creates the Kernel and the `events-db` datasource before DBOS launches. The datasource
has a separate pool of two connections; the repository receives a scoped Drizzle from the same
transaction in which DBOS stores the checkpoint. The system table `dbos.transaction_completion` is
initialized by the standard Postgres datasource, as in other services using this pattern.

`e2e/tests/dbos-runtime/events-publication.spec.ts` uses the real factory of the built EventsModule,
the repository and the Events PostgreSQL schema. On 2026-09-10 two scenarios passed in 2.4 s:
retrying a successful publication preserves the original fields, and an error after the insert rolls
back the event and the success checkpoint without consuming an eventSequence. The database is set
via `DBOS_EVENTS_TEST_DATABASE_URL` and must be named `csv_import_r0_events_*`. The command is the
same as above, with the file `tests/dbos-runtime/events-publication.spec.ts` and the same dedicated
configuration.

This check confirms the repository/datasource and does not start the `events.emit` broker, dispatch
or consumers. A successful Events build also does not replace the remaining R0 acceptance.

## Remaining R0 acceptance conditions

- Wiring in real canonical commands and all effects of service → Events → Audit/Media.
- Standard Policy authorization of recovery instead of the prototype's isolated permissions table.
- Preserving the original identity of EventEmit, dispatch and every handler on terminal failure.
- Removing the dependency of Events delivery on its own handler jobs/leases/retry policy queue in
  favour of DBOS, as the architecture contract requires.
- Verifying a lost response and a crash of a separate process, including the moment after the
  storage write and before File, and the absence of a late write by a previously accepted child.
- Verifying recovery after permission revocation/author deletion, and retention of results and
  artifacts.
- Verifying the independent shared R8 admission across several processes with a restart and another
  tenant.

Until these checks pass, R0 is not accepted; production receipts/fences and the import executor are
not wired in.
