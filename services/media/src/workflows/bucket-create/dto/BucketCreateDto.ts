import { z } from "zod";
import type { UserError } from "../../../kernel/BaseScript.js";

export const bucketCreateSchema = z.object({
  bucketName: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(63)
    .regex(
      /^(?!xn--)(?!\d+\.\d+\.\d+\.\d+$)(?!.*\.\.)[a-z0-9][a-z0-9.-]*[a-z0-9]$/,
      "bucketName is not a valid bucket name",
    ),
  region: z
    .string()
    .trim()
    .max(32)
    .regex(/^[a-z]{2}(-gov)?-[a-z]+-[0-9]$/, "region is not a valid region")
    .optional(),
  status: z
    .string()
    .trim()
    .pipe(z.enum(["active", "archived"]))
    .optional(),
  priority: z.number().int().min(0).max(1000).optional(),
  endpointUrl: z.string().trim().max(2048).nullish(),
});

export interface BucketCreateParams {
  readonly bucketName: string;
  readonly region?: string;
  readonly status?: string;
  readonly priority?: number;
  readonly endpointUrl?: string | null;
}

export interface BucketCreateResult {
  bucket: { id: string } | null;
  userErrors: UserError[];
}
