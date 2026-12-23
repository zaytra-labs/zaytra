import { z } from "zod";
const strings = z.array(z.string().min(1));
const policy = z
  .object({
    resource: z.string().min(1),
    action: z.string().min(1).optional(),
    actionRule: z.enum(["installation", "installation-update"]).optional(),
    organizationPath: z.string().optional(),
    projectPath: z.string().optional(),
    subjectPath: z.string().optional(),
    domain: z.string().optional(),
  })
  .strict()
  .refine((p) => p.action || p.actionRule, "Policy needs action or actionRule");
const workflow = z
  .object({
    name: z.string().min(1),
    className: z.string().min(1),
    configName: z.string().min(1).optional(),
    execution: z.enum(["direct", "queued"]),
    group: z.string().min(1),
    queue: z.string().min(1).optional(),
    partition: z.enum(["global", "organization", "project", "event"]).optional(),
    partitionDiscriminatorPath: z.string().min(1).optional(),
    idempotencyStrategy: z.enum(["client", "workflow", "content", "time-window"]).optional(),
    waitsFor: strings.optional(),
    authorization: z.enum(["account", "tenant"]).optional(),
    serviceAccess: z
      .strictObject({
        effect: z.literal(true).optional(),
        callers: z.union([z.literal("registered"), strings.min(1)]),
        scope: z.enum(["instance", "organization", "project", "event"]),
      })
      .optional(),
    policies: z.array(policy),
  })
  .strict()
  .refine(({ authorization, serviceAccess, policies }) => {
    if (policies.length && (authorization === "account" || serviceAccess)) {
      return false;
    }
    if (!serviceAccess || !authorization) {
      return true;
    }
    return (authorization === "account") === (serviceAccess.scope === "instance");
  }, "Workflow authorization, service access and policies must agree");
// Runtime still performs topology/contribution validation against the complete configuration.
export const staticDeclarationSchema = z
  .object({
    service: z.string().min(1),
    roles: z.array(z.enum(["api", "worker", "scheduler"])),
    groups: strings,
    workflows: z.array(workflow),
    queues: z.array(
      z
        .object({
          name: z.string().min(1),
          group: z.string().min(1),
          applicationStrategy: z.enum(["queue", "workflow"]).optional(),
          globalConcurrency: z.number().int().positive().optional(),
          workerConcurrency: z.number().int().positive().optional(),
          partitionConcurrency: z.number().int().positive().optional(),
          partitionWorkerConcurrency: z.number().int().positive().optional(),
          partitionKeyStrategy: z.enum(["command", "workflow", "explicit"]).optional(),
          onConflict: z.enum(["always_update", "never_update"]).optional(),
        })
        .strict(),
    ),
    dependencies: strings.optional(),
    contributions: z.record(z.string(), z.unknown()).optional(),
    migrations: z
      .object({ database: z.enum(["service", "workflows"]).optional() })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    ({ service, workflows, queues }) =>
      workflows.every(
        ({ serviceAccess, partition, partitionDiscriminatorPath, queue, execution }) => {
          if (serviceAccess?.scope !== "event" && partition !== "event") {
            return true;
          }
          if (service !== "events" || serviceAccess?.scope !== "event" || serviceAccess.effect) {
            return false;
          }
          if (partition !== "event") {
            return partition === undefined;
          }
          return (
            execution === "queued" &&
            partitionDiscriminatorPath === "orderingKey" &&
            queues.some((q) => q.name === queue && q.partitionKeyStrategy === "workflow")
          );
        },
      ),
    "Event scope is reserved for Events and partitioned delivery requires an ordering key",
  )
  .refine(
    ({ service, workflows }) =>
      workflows.every(
        ({ serviceAccess: access }) =>
          !access?.effect ||
          (access.scope !== "instance" &&
            Array.isArray(access.callers) &&
            access.callers.length === 1 &&
            access.callers[0] === service),
      ),
    "Only a service's own organization or project workflow can complete admitted work",
  );
