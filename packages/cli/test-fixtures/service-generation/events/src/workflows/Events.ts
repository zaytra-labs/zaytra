import { Workflow } from "@zaytra/service-runtime";
export class EventDispatchWorkflow {
  @Workflow("dispatch", {
    serviceAccess: { callers: ["events"], scope: "event" },
    execution: "queued",
    group: "operations",
    queue: "event_dispatch",
    waitsFor: ["events.dispatchPage"],
  })
  async run() {}
}
export class EventDispatchPageWorkflow {
  @Workflow("dispatchPage", {
    serviceAccess: { callers: ["events"], scope: "event" },
    execution: "direct",
    group: "api",
  })
  async run() {}
}
export class EventDispatchFollowUpWorkflow {
  @Workflow("dispatchFollowUp", {
    serviceAccess: { callers: ["events"], scope: "event" },
    execution: "direct",
    group: "api",
    waitsFor: ["events.dispatch"],
  })
  async run() {}
}
export class EventSettlePageWorkflow {
  @Workflow("settlePage", {
    serviceAccess: { callers: ["events"], scope: "event" },
    execution: "direct",
    group: "api",
    waitsFor: ["events.deliver"],
  })
  async run() {}
}
export class EventDeliveryAttemptWorkflow {
  @Workflow("deliverAttempt", {
    serviceAccess: { callers: ["events"], scope: "event" },
    execution: "queued",
    group: "operations",
    partition: "event",
    partitionDiscriminatorPath: "orderingKey",
    queue: "event_handler_attempts",
  })
  async run() {}
}
export class EventDeliveryWorkflow {
  @Workflow("deliver", {
    serviceAccess: { callers: ["events"], scope: "event" },
    execution: "queued",
    group: "operations",
    partition: "event",
    partitionDiscriminatorPath: "orderingKey",
    queue: "event_delivery",
    waitsFor: ["events.deliverAttempt"],
  })
  async run() {}
}
export class EventEmitWorkflow {
  @Workflow("emit", {
    authorization: "tenant",
    serviceAccess: { callers: "registered", scope: "event" },
    execution: "direct",
    group: "api",
  })
  async run() {}
}
export class EventCleanupGlobalWorkflow {
  @Workflow("cleanupGlobal", {
    serviceAccess: { callers: ["events"], scope: "instance" },
    execution: "queued",
    group: "maintenance",
    partition: "global",
    queue: "background_maintenance",
  })
  async run() {}
}
