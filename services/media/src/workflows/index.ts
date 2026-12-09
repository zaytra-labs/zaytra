import {
  FileHardDeleteWorkflow,
  type FileHardDeleteOutput,
} from "./file-hard-delete/FileHardDeleteWorkflow.js";
import {
  FileGarbageCollectorGlobalWorkflow,
  type FileGarbageCollectorInput,
  type FileGarbageCollectorOutput,
} from "./file-garbage-collector/FileGarbageCollectorWorkflow.js";
import {
  FileDeleteCleanupWorkflow,
  type FileDeleteCleanupOutput,
} from "./file-delete-cleanup/FileDeleteCleanupWorkflow.js";
import { FileUpdateWorkflow } from "./file-update/FileUpdateWorkflow.js";
import { FileDeleteWorkflow } from "./file-delete/FileDeleteWorkflow.js";
import { CdnConfigurationUpdateWorkflow } from "./cdn-configuration-update/CdnConfigurationUpdateWorkflow.js";
import { CdnConfigurationDeleteWorkflow } from "./cdn-configuration-delete/CdnConfigurationDeleteWorkflow.js";
import { CdnConfigurationCreateWorkflow } from "./cdn-configuration-create/CdnConfigurationCreateWorkflow.js";
import { BucketCreateWorkflow } from "./bucket-create/BucketCreateWorkflow.js";
import { FileCreateExternalWorkflow } from "./file-create-external/FileCreateExternalWorkflow.js";
import { FileUploadFromUrlWorkflow } from "./file-upload-from-url/FileUploadFromUrlWorkflow.js";
import { FileUploadFromUrlItemWorkflow } from "./file-upload-from-url-item/FileUploadFromUrlItemWorkflow.js";

export {
  FileHardDeleteWorkflow,
  FileGarbageCollectorGlobalWorkflow,
  FileDeleteCleanupWorkflow,
  FileUpdateWorkflow,
  FileDeleteWorkflow,
  CdnConfigurationUpdateWorkflow,
  CdnConfigurationDeleteWorkflow,
  CdnConfigurationCreateWorkflow,
  BucketCreateWorkflow,
  FileCreateExternalWorkflow,
  FileUploadFromUrlWorkflow,
  FileUploadFromUrlItemWorkflow,
};

export type {
  FileHardDeleteOutput,
  FileGarbageCollectorInput,
  FileGarbageCollectorOutput,
  FileDeleteCleanupOutput,
};

export const workflows = [
  FileHardDeleteWorkflow,
  FileGarbageCollectorGlobalWorkflow,
  FileDeleteCleanupWorkflow,
  FileUpdateWorkflow,
  FileDeleteWorkflow,
  CdnConfigurationUpdateWorkflow,
  CdnConfigurationDeleteWorkflow,
  CdnConfigurationCreateWorkflow,
  BucketCreateWorkflow,
  FileCreateExternalWorkflow,
  FileUploadFromUrlWorkflow,
  FileUploadFromUrlItemWorkflow,
];
