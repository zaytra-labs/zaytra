import { z } from "zod";
import type { UserError } from "../../../kernel/BaseScript.js";

export const fileCreateExternalSchema = z.object({
  provider: z.string().trim().min(1, "provider is required").max(32),
  externalId: z.string().trim().min(1, "externalId is required").max(255),
  url: z.string().trim().min(1, "url is required").max(2048),
  thumbnailUrl: z.string().trim().max(2048).optional(),
  originalName: z.string().trim().max(255).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  durationMs: z.number().int().positive().optional(),
  altText: z.string().trim().max(255).optional(),
  providerMeta: z.unknown().optional(),
  idempotencyKey: z.string().trim().min(1).max(255).optional(),
});

export interface FileCreateExternalParams {
  readonly provider: string;
  readonly externalId: string;
  readonly url: string;
  readonly thumbnailUrl?: string;
  readonly originalName?: string;
  readonly width?: number;
  readonly height?: number;
  readonly durationMs?: number;
  readonly altText?: string;
  readonly providerMeta?: Record<string, unknown>;
  readonly idempotencyKey?: string;
  // ownerId is taken from project context (this.projectId)
}

export interface FileCreateExternalResult {
  file: { id: string } | null;
  /** False for an existing file that the command found by its identity. */
  created: boolean;
  userErrors: UserError[];
}
