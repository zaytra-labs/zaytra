# Update with operations

`<aggregate>Update` takes the id and an ordered list of operations; each operation sets exactly one
field. Validate every operation before writing anything, return all user errors at once, then apply
one patch in one `@TransactionalStep`:

```graphql
input MonitorUpdateOperationInput {        # exactly one field per operation
  setName: String
  setUrl: String
  pause: Boolean
  resume: Boolean
}
input MonitorUpdateInput { id: ID! operations: [MonitorUpdateOperationInput!]! }
function planPatch(operations: MonitorUpdateOperation[]) {
  const patch: MonitorPatch = {}; const errors: UserError[] = [];
  if (operations.length === 0) errors.push({ code: "NO_OPERATIONS", message: "At least one operation is required", field: ["operations"] });
  operations.forEach((operation, index) => {
    const set = Object.entries(operation).filter(([, value]) => value !== null && value !== undefined);
    if (set.length !== 1) { errors.push({ code: "INVALID_OPERATION", message: "Each operation must set exactly one field", field: ["operations", String(index)] }); return; }
    if (operation.setName != null) { const e = validateName(operation.setName); if (e) errors.push(e); else patch.name = operation.setName.trim(); }
    else if (operation.setUrl != null) { const e = validateUrl(operation.setUrl); if (e) errors.push(e); else patch.url = operation.setUrl; }
    else if (operation.pause) patch.status = "PAUSED";
    else if (operation.resume) patch.status = "UNKNOWN";
  });
  return { patch, errors };
}
```

Re-read the row inside the transactional step (not found, unique name taken) and return those as
user errors too. The audit payload gets one operation per input operation. `#service` also exports
`ServiceAggregateUpdateWorkflow` for this shape; the plain `ServiceWorkflow` above is the verified
path.
