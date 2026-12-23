import type { Media } from "@zaytra/broker-contracts";
import { z } from "zod";

export type UploadGeneratedFileParams = Media.UploadGeneratedFileParams & {
  /** Set by the action for App callers; never accepted from the broker payload. */
  readonly privateOwner?: string;
  readonly organizationId?: string;
  readonly maxBytes?: number;
  readonly evidence?: boolean;
};
export type UploadGeneratedFileResult = Media.UploadGeneratedFileResult;
export type DeleteOwnedFilesParams = Media.DeleteOwnedFilesParams & {
  privateOwner?: string;
  organizationId?: string;
};
export type DeleteOwnedFilesResult = Media.DeleteOwnedFilesResult;

const ownerSchema = z.object({
  type: z.enum(["organization", "project", "user_profile"]),
  id: z.string().min(1).max(255),
});

export const uploadGeneratedFileSchema = z
  .object({
    owner: ownerSchema,
    entityRef: z.object({
      service: z.string().min(1).max(64),
      entityType: z.string().min(1).max(128),
      entityId: z.string().min(1).max(255),
    }),
    role: z.string().min(1).max(128),
    filename: z.string().min(1).max(255),
    mimeType: z.string().min(1).max(127),
    contentBase64: z
      .string()
      .min(1)
      .max(28 * 1024 * 1024)
      .optional(),
    contentChunksBase64: z
      .array(
        z
          .string()
          .min(1)
          .max(12 * 1024 * 1024),
      )
      .min(1)
      .max(4)
      .optional(),
    expiresAt: z.string().datetime({ offset: true }).optional(),
    idempotencyKey: z.string().min(1).max(255),
  })
  .superRefine((input, context) => {
    if ([input.contentBase64, input.contentChunksBase64].filter(Boolean).length !== 1) {
      context.addIssue({
        code: "custom",
        message: "Provide exactly one generated file content representation",
      });
    }
  });

export const deleteOwnedFilesSchema = z.object({
  owner: ownerSchema,
  fileIds: z.array(z.string().uuid()).max(100),
  permanent: z.boolean().optional(),
});
