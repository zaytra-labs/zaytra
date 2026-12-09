export default {
  groups: ["operations", "maintenance"],
  queues: [
    {
      applicationStrategy: "workflow",
      globalConcurrency: 32,
      group: "operations",
      name: "event_dispatch",
      workerConcurrency: 32,
    },
    {
      applicationStrategy: "workflow",
      globalConcurrency: 32,
      group: "operations",
      name: "event_delivery",
      partitionConcurrency: 1,
      partitionKeyStrategy: "workflow",
      partitionWorkerConcurrency: 1,
      workerConcurrency: 32,
    },
    {
      applicationStrategy: "workflow",
      globalConcurrency: 32,
      group: "operations",
      name: "event_handler_attempts",
      partitionConcurrency: 1,
      partitionKeyStrategy: "workflow",
      partitionWorkerConcurrency: 1,
      workerConcurrency: 32,
    },
  ],
  roles: ["api", "worker", "scheduler"],
};
