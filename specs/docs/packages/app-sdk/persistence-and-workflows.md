# Storage, workflows and HTTP in the App SDK

## Transactions

`requireAppSqlPool(host)` checks the host's SQL capabilities, and
`requireAppTransactionDataSource(host)` provides the DBOS transaction data source. `AppDatabase`
routes repository queries through the current transaction from AsyncLocalStorage. A regular
transaction gets a dedicated connection and runs BEGIN/COMMIT/ROLLBACK; `AppTransactionalStep` uses
the DBOS checkpoint transaction. Nested work joins the current transaction. External calls are made
after it completes.

Raw SQL results keep the same date contract inside and outside a transactional step: `timestamp` and
`timestamptz` are returned as `Date`. The adapter converts Drizzle rows by the OIDs of the result
columns; text fields and dates inside JSON are left unconverted.

An App adds only its own locks and SQL; there is no need to copy connection management or to cast
`as Pool`. SQL errors must not be shown to the user or written to public logs without scrubbing
parameters.

## Workflow registration

`defineAppWorkflowDocuments` contains local names and recovery intervals. `registerAppWorkflows`
takes this catalog and the full set of handlers. Workflows, schedules and the host execution
declaration are registered from a single catalog. The catalog is exported from the App package;
`services/apps/src/runtime-declaration.ts` uses its names. Adding a handler without changing the
catalog does not add a hidden executable contract.

An App schedule (`AppScheduleDefinition`) starts a workflow with the ID `app-schedule:<hash>`. The
`appActivation` wrapper records the run outcome in `apps.app_installation_schedules`: the success
time or `APP_SCHEDULE_WORKFLOW_FAILED`. The scheduler does not read DBOS history. A run that has not
recorded an outcome within three periods (at least five minutes) is considered lost
(`APP_SCHEDULE_OUTCOME_MISSING`, metric `zaytra.apps.schedule.outcome_missing`), and the next period
is started again. Therefore a schedule workflow must be idempotent by `scheduledFor` and must not
run longer than three periods. Normative: BR-k7s2 and BR-v3h8 in
[[specs/canonical/services/apps/workflow-app-activation]].

Creating dependencies remains the job of App composition. The catalog does not replace dependency
injection, transactional step decorators or domain typing of input data.

## HTTP and GraphQL

`appHttpRequest` makes a single attempt. The timeout covers receiving headers and reading the body;
the response size is limited, redirects are forbidden, an external AbortSignal is supported. The App
checks the status and validates the JSON against a schema. There is no automatic retry of a
non-idempotent request: the decision to retry is made based on the proven effect of the command.

`getAppHttpContext(request)` returns the request deadline and signal set by the host. Access does
not depend on carrying Fastify declaration merging over into the built package.

A GraphQL handler gets the App instance through `context.instance`. The host passes the same
instance that was created by `definition.create`; no global WeakMap is needed to look up the
instance.
