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
    partition: z.enum(["global", "organization", "project"]).optional(),
    partitionDiscriminatorPath: z.string().min(1).optional(),
    idempotencyStrategy: z.enum(["client", "workflow", "content", "time-window"]).optional(),
    waitsFor: strings.optional(),
    policies: z.array(policy),
  })
  .strict();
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
  .strict();
