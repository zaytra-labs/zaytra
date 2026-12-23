---
title: Choosing the queue and partition key of a service workflow
distribution: public
tags:
  - workflow
  - queue
  - partition
  - dbos
---

# Workflow queues and partition keys

A service command is a durable workflow. The platform contract `5085` (durable workflow, BR-q7n2)
decides how it runs; this document shows how a service declares it and starts it.

## Admin command identity

Root Admin create, update and delete commands use `source: "time-window"` with `windowMs: 5_000` and
`requestTimestamp` from the request context. Use the trusted organization and stable operation name.
For a create that allocates its ID inside the workflow, use the project ID as `resourceId`. For
update and delete use the decoded aggregate ID. Hash only normalized command parameters. The queue
partition orders commands independently of their identity. Keep a domain uniqueness constraint or
receipt to protect against retries after workflow history is removed.

## Create: direct execution

Creating an entity runs directly in the API runtime, without a queue. The workflow declares no
execution options:

```ts
@Workflow("monitorCreate")
```

## Update and delete: the shared aggregate queue

Updating and deleting an existing root aggregate run on the shared queue `aggregate_mutations`. The
queue runs one job per partition at a time, so two commands on the same object never overlap, while
different objects run in parallel.

The queue takes an **explicit** key: the caller passes it, the declaration does not name a partition
scope.

```ts
@Workflow("monitorUpdate", {
  execution: "queued",
  queue: "aggregate_mutations",
  group: "mutations",
})
```

```ts
await this.workflows.monitorUpdate(input, {
  idempotency: {
    source: "time-window",
    requestTimestamp: this.ctx.requestTimestamp,
    windowMs: 5_000,
    organizationId,
    resourceId: monitorId,
    operation: "monitorUpdate",
    content: input.operations,
  },
  enqueueOptions: { queuePartitionKey: `${projectId}:Monitor:${monitorId}` },
});
```

- The key is `<projectId>:<AggregateType>:<id>` and is the same for update and delete of one object.
  A command that changes a child entity inside a root command uses the key of the root.
- The runtime prefixes the key with the service name, so two services never share a partition.
- A start without the key fails with `Workflow <name> requires a queue partition key`.
- A declaration with `partition` on this queue stops the runtime with
  `Workflow partition scope is unsupported by queue aggregate_mutations`, and the message names the
  workflow and the explicit key.
- The shared queue `projection_updates` also takes an explicit key; the runtime prefixes it with the
  service name in the same way.

## Background, bulk and maintenance work: workflow-scoped keys

The shared queues `background_operations`, `bulk_operations` and `background_maintenance` derive the
key themselves. The declaration names the scope and the caller passes no key:

```ts
@Workflow("reportExport", {
  execution: "queued",
  queue: "bulk_operations",
  group: "operations",
  partition: "project",
})
```

The scope is `project`, `organization` or `global`; a `global` workflow name ends with `Global`.
`partitionDiscriminatorPath` splits one tenant's jobs further by a field of the input, for example
one partition per delivery.

## Queues of a service

A service that needs its own limits declares a queue under `queues` in its declaration. A
partitioned queue sets `partitionKeyStrategy`:

- `workflow`: the key comes from the `partition` scope of the workflow declaration, as on the shared
  background queues;
- `explicit`: the caller passes `enqueueOptions.queuePartitionKey`, as on `aggregate_mutations`;
- `command`: the qualified workflow name groups all starts of one command in the same partition. The
  workflow declares no `partition` and the caller passes no key. Set `partitionConcurrency: 1` to
  run one start at a time across all workers. Higher limits allow concurrent starts in that
  partition.

A queue without partition limits takes no key and no `partition`. A key passed to a queue that
derives its own stops the start with
`Workflow <name> derives its queue partition key from its declaration`.
