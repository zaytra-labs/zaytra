import { z } from "zod";
import {
  LocaleCodeEnum,
  type ProjectStatus,
  type LocaleCode,
} from "../../../repositories/models/index.js";
import { timezoneSchema } from "../../shared/timezoneSchema.js";
import type { ProjectPayload } from "./shared.js";

/**
 * Project name validation schema (URL-friendly identifier)
 */
export const projectNameSchema = z
  .string()
  .min(3, "Name must be at least 3 characters")
  .max(63, "Name must be at most 63 characters")
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Name must use lowercase letters, numbers, and single hyphen separators",
  );

/**
 * Project create input schema
 */
export const projectCreateInputSchema = z.object({
  organizationId: z.string().uuid("Invalid organization ID"),
  /** URL-friendly identifier (e.g., "my-project") */
  name: projectNameSchema,
  /** Human-readable display name (e.g., "My Project") */
  displayName: z.string().min(1, "Display name is required").max(255),
  locales: z.array(z.nativeEnum(LocaleCodeEnum)).min(1, "At least one locale is required"),
  status: z.enum(["active", "inactive"]).optional(),
  timezone: timezoneSchema.optional(),
  email: z.string().email("Invalid email format").optional().nullable(),
});

export type ProjectCreateInput = z.infer<typeof projectCreateInputSchema>;

export interface ProjectCreateParams {
  organizationId: string;
  /** URL-friendly identifier (e.g., "my-project") */
  name: string;
  /** Human-readable display name (e.g., "My Project") */
  displayName: string;
  locales: LocaleCode[];
  status?: ProjectStatus;
  timezone?: string;
  email?: string | null;
}

export type ProjectCreateResult = ProjectPayload;
