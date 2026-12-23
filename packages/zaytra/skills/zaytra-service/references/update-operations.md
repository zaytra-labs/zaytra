# Update with operations

Pass the decoded root ID separately from the mapped operations. The transport accepts a required
operations object. Only repeatable actions use arrays.

```graphql
extend type Mutation {
  monitorUpdate(monitorId: ID!, operations: MonitorUpdateInput!): MonitorUpdatePayload!
}

input MonitorUpdateInput {
  fields: MonitorFieldsInput
  status: MonitorStatus
}

input MonitorFieldsInput {
  name: String
  url: String
}

enum MonitorStatus {
  ACTIVE
  PAUSED
}

type MonitorUpdatePayload {
  monitor: Monitor
  operationResults: [MonitorOperationResult!]!
  userErrors: [MonitorUserError!]!
}

type MonitorOperationResult {
  type: String!
  applied: Boolean!
  errors: [MonitorUserError!]!
}
```

1. In the namespace resolver use the generated argument type. Decode `monitorId` with
   `decodeGlobalIdByType(monitorId, "Monitor")`. Reject an empty operations object and empty field
   groups before starting a workflow. Map fields and status to an ordered immutable plan, recording
   paths such as `["operations", "fields", "url"]`. Preserve the order of repeatable actions.
2. Launch from a command use case with the trusted scope, five-second window and the same aggregate
   partition key used by delete. Keep the workflow, its own `scripts/` and `dto/` together under
   `workflows/monitor-update/`.
3. Extend `ServiceAggregateUpdateWorkflow` from `#service`. Prevalidate permissions, ownership and
   dependent changes through workflow-local use cases before writing. Run each dependent group in
   one `@TransactionalStep()`, rechecking invariants under the transaction. Throw on failure after a
   write. Allow partial application only across explicitly independent groups.
4. Return one result per public operation in order, even when two operations share a transaction.
   Preserve error paths and aggregate the errors into `userErrors`. Publish one audited event for
   the actual changes after commit through a `@ChildWorkflowStep()`. Skip the event for a no-op.
5. For recoverable multi-group commands, store each group's immutable outcome with its changes,
   including unchanged outcomes. Follow `command-application-recovery` before retrying an ambiguous
   write or completing pending effects.
