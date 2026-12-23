import { z } from "zod";
import { writeDomain } from "./writeDomain.js";

const scope = { organizationId: z.uuid() };
const existing = { ...scope, roleId: z.uuid().lowercase() };
const displayName = z.string().min(1).max(128);
const description = z.string().max(512);
const permission = z.strictObject({
  resource: z.string().min(1),
  action: z.enum(["read", "write", "admin"]),
});

export const roleCreate = z.strictObject({
  ...scope,
  name: z.string().regex(/^[a-z0-9_-]{1,64}$/),
  domain: writeDomain,
  displayName,
  description: description.optional(),
  permissions: z.array(permission).min(1, "At least one permission is required"),
});

export const roleUpdate = z.strictObject({
  ...existing,
  operations: z
    .strictObject({
      displayName: displayName.optional(),
      description: description.optional(),
      permissions: z.array(permission).optional(),
    })
    .refine((value) => Object.values(value).some((field) => field !== undefined), {
      message: "At least one role change is required",
    }),
});

export const roleDelete = z.strictObject(existing);

export type OrganizationRolePosition =
  | { readonly type: "roleCreate"; readonly command: z.infer<typeof roleCreate> }
  | { readonly type: "roleUpdate"; readonly command: z.infer<typeof roleUpdate> }
  | { readonly type: "roleDelete"; readonly command: z.infer<typeof roleDelete> };
