import { isGlobalIdType } from "@zaytra/graphql-global-id";
import { z } from "zod";

/**
 * Global ID types of audit identities: a platform type or a type registered in this process. Every
 * runtime registers `contributions.globalIdTypes` of all configured services before modules load,
 * so the producer and Audit accept the same types, and Audit never stores an identity it cannot
 * encode when the history is read.
 */
const auditIdentityTypeSchema = z
  .string()
  .min(1)
  .max(64)
  .refine((type) => isGlobalIdType(type), {
    message: "Audit identity type must be a registered Global ID type",
  });

const auditIdentitySchema = z
  .object({ type: auditIdentityTypeSchema, id: z.string().min(1) })
  .strict();

const auditValueSchema = z
  .object({
    state: z.enum(["VISIBLE", "MASKED", "OMITTED"]),
    value: z.unknown().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const hasValue = Object.prototype.hasOwnProperty.call(value, "value");
    if (value.state === "VISIBLE" && (!hasValue || value.value === undefined)) {
      context.addIssue({
        code: "custom",
        path: ["value"],
        message: "Visible audit values must carry data",
      });
    }
    if (value.state !== "VISIBLE" && hasValue) {
      context.addIssue({
        code: "custom",
        path: ["value"],
        message: "Only visible audit values may carry data",
      });
    }
  });

const auditChangeSchema = z
  .object({
    path: z.string().min(1).max(512),
    kind: z.enum(["SET", "ADD", "REMOVE", "MOVE"]),
    before: auditValueSchema.optional(),
    after: auditValueSchema.optional(),
  })
  .strict();

const auditOperationSchema = z
  .object({
    position: z.number().int().nonnegative(),
    type: z.string().min(1).max(128),
    action: z.enum(["CREATE", "UPDATE", "DELETE", "MOVE", "LINK", "UNLINK"]),
    target: auditIdentitySchema.optional(),
    changes: z.array(auditChangeSchema),
  })
  .strict();

const auditApplicationSchema = z
  .object({
    groupId: z.string().min(1).max(512),
    positions: z.array(z.number().int().nonnegative()).min(1),
    subject: auditIdentitySchema,
    appliedAt: z.string().datetime({ offset: true }),
    // Zod runs a refinement even after a failed format check, so the range check guards itself.
    applicationSequence: z
      .string()
      .regex(/^[1-9][0-9]*$/)
      .refine(
        (value) => !/^[1-9][0-9]*$/.test(value) || BigInt(value) <= 9223372036854775807n,
        "Audit application sequence must fit a signed 64-bit integer",
      ),
  })
  .strict();

/**
 * Schema of the `aggregate-mutation` audit envelope, version 1. The producer checks it when it
 * builds the envelope, and Audit checks it again when the event is delivered. An envelope may carry
 * no operations: the entry then records the action on the aggregate itself.
 */
export const aggregateMutationAuditSchema = z
  .object({
    applications: z.array(auditApplicationSchema).optional(),
    kind: z.literal("aggregate-mutation"),
    schemaVersion: z.literal(1),
    projectId: z.string().min(1),
    action: z.enum(["CREATE", "UPDATE", "DELETE"]),
    command: z.string().min(1).max(128),
    aggregate: auditIdentitySchema,
    operations: z.array(auditOperationSchema).superRefine((operations, context) => {
      const positions = new Set<number>();
      for (const operation of operations) {
        if (positions.has(operation.position)) {
          context.addIssue({
            code: "custom",
            message: "Audit operation positions must be unique",
          });
        }
        positions.add(operation.position);
      }
    }),
  })
  .strict();
