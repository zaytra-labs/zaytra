import { projectDomainId } from "./accessScope.js";
import { z } from "zod";

// Persist only the facts needed for replay. In particular, never serialize a workflow input,
// script context, loaded user or session. The array index is the original operation position.
const id = z.string().min(1);
const operation = z.enum([
  "fields",
  "ownership",
  "memberInvite",
  "memberRemove",
  "memberAccessGrant",
  "memberRoleChange",
  "memberAccessRemove",
  "roleCreate",
  "roleUpdate",
  "roleDelete",
]);
const entity = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("Organization"), id }),
  z.strictObject({ type: z.literal("User"), id }),
  z.strictObject({ type: z.literal("OrganizationMember"), id }),
  z.strictObject({ type: z.literal("Member"), id }),
  z.strictObject({ type: z.literal("Role"), id }),
]);
const auditValue = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("OMITTED") }),
  z.strictObject({ state: z.literal("VISIBLE"), value: z.string().nullable() }),
]);
const change = z.strictObject({
  path: id,
  kind: z.enum(["SET", "ADD", "REMOVE"]),
  before: auditValue.optional(),
  after: auditValue.optional(),
});
const success = z
  .strictObject({
    type: operation,
    applied: z.boolean(),
    entity: entity.optional(),
    role: z.strictObject({ name: id, domain: id }).optional(),
    // A committed invitation needs the original first assignment even after revocation.
    assignmentId: id.optional(),
    userId: id.optional(),
    domain: id.optional(),
    audit: z
      .strictObject({
        action: z.enum(["CREATE", "UPDATE", "DELETE", "LINK", "UNLINK"]),
        changes: z.array(change).min(1),
        affectedUserIds: z.array(id),
      })
      .optional(),
  })
  .refine((item) => {
    if (item.applied !== !!item.audit || (item.applied && !item.entity)) {
      return false;
    }
    const roleResult =
      item.type === "roleCreate" || item.type === "roleUpdate" || item.type === "roleDelete";
    if (roleResult !== !!item.role || (roleResult && !item.entity)) {
      return false;
    }
    if (item.role && item.role.domain !== "org" && !projectDomainId(item.role.domain)) {
      return false;
    }
    if ((item.type === "roleCreate" || item.type === "roleDelete") && !item.applied) {
      return false;
    }
    const assigned = ["memberInvite", "memberAccessGrant", "memberRoleChange"].includes(item.type);
    if (
      assigned &&
      (!item.entity ||
        !item.userId ||
        !item.domain ||
        (item.domain !== "org" && !projectDomainId(item.domain)) ||
        (item.audit &&
          (item.audit.affectedUserIds.length !== 1 ||
            item.audit.affectedUserIds[0] !== item.userId)))
    ) {
      return false;
    }
    if (!assigned && (item.userId || item.domain)) {
      return false;
    }
    if (
      ["memberInvite", "memberRemove", "memberAccessRemove"].includes(item.type) &&
      !item.applied
    ) {
      return false;
    }
    const expected = {
      fields: "Organization",
      ownership: "User",
      memberInvite: "OrganizationMember",
      memberRemove: "OrganizationMember",
      memberAccessGrant: "Member",
      memberRoleChange: "Member",
      memberAccessRemove: "Member",
      roleCreate: "Role",
      roleUpdate: "Role",
      roleDelete: "Role",
    } as const;
    return (
      (!item.entity || item.entity.type === expected[item.type]) &&
      !!item.assignmentId === (item.type === "memberInvite" && item.applied)
    );
  });
const attachment = { fileId: id, attachmentId: id, effectId: id };
const rejection = z.strictObject({
  type: operation,
  applied: z.literal(false),
  status: z.enum(["rejected", "rolledBack", "skipped"]),
  errors: z
    .array(z.strictObject({ code: id, message: id, field: z.array(z.string()).nullable() }))
    .min(1),
});

export const organizationUpdateOutcome = z.discriminatedUnion("kind", [
  z
    .strictObject({
      kind: z.literal("committed"),
      operations: z.array(success).min(1),
      media: z
        .strictObject({ ...attachment, kind: z.enum(["releasePrevious", "releaseUnused"]) })
        .optional(),
      eventId: id.optional(),
      application: z
        .strictObject({
          subject: z.strictObject({ type: id, id }),
          positions: z.array(z.number().int().nonnegative()).min(1),
          appliedAt: z.iso.datetime(),
          applicationSequence: id,
          groupId: id,
        })
        .optional(),
    })
    .refine(
      (value) =>
        value.operations.some((op) => op.applied) === !!value.eventId &&
        (value.media?.kind !== "releasePrevious" ||
          value.operations.some((op) => op.type === "fields" && op.applied)),
    ),
  z.strictObject({
    kind: z.literal("rejected"),
    operations: z
      .array(rejection)
      .min(1)
      .refine((items) => items.some((item) => item.status === "rejected")),
    media: z.strictObject({ ...attachment, kind: z.literal("releasePrepared") }).optional(),
  }),
]);

export type OrganizationUpdateOutcome = z.infer<typeof organizationUpdateOutcome>;
