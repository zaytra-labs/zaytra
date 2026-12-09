import { Workflow } from "@zaytra/service-runtime";
export class EventDispatchWorkflow {
  @Workflow("dispatch", {
    execution: "queued",
    group: "operations",
    queue: "event_dispatch",
    waitsFor: ["events.dispatchPage"],
  })
  async run() {}
}
export class EventDispatchPageWorkflow {
  @Workflow("dispatchPage", { execution: "direct", group: "api" })
  async run() {}
}
export class EventSettlePageWorkflow {
  @Workflow("settlePage", { execution: "direct", group: "api", waitsFor: ["events.deliver"] })
  async run() {}
}
export class EventDeliveryAttemptWorkflow {
  @Workflow("deliverAttempt", {
    execution: "queued",
    group: "operations",
    partition: "organization",
    partitionDiscriminatorPath: "orderingKey",
    queue: "event_handler_attempts",
  })
  async run() {}
}
export class EventDeliveryWorkflow {
  @Workflow("deliver", {
    execution: "queued",
    group: "operations",
    partition: "organization",
    partitionDiscriminatorPath: "orderingKey",
    queue: "event_delivery",
    waitsFor: ["events.deliverAttempt"],
  })
  async run() {}
}
export class EventEmitWorkflow {
  @Workflow("emit", { execution: "direct", group: "api" })
  async run() {}
}
export class EventCleanupGlobalWorkflow {
  @Workflow("cleanupGlobal", {
    execution: "queued",
    group: "maintenance",
    partition: "global",
    queue: "background_maintenance",
  })
  async run() {}
}
