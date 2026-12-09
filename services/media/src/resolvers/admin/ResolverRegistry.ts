import { FileUploadFromUrlJobResolver } from "./FileUploadFromUrlJobResolver.js";
import { BucketResolver } from "./BucketResolver.js";
import { CdnConfigurationResolver } from "./CdnConfigurationResolver.js";
import { CdnDeliveryPreviewResolver } from "./CdnDeliveryPreviewResolver.js";
import { CdnRoutingRuleResolver } from "./CdnRoutingRuleResolver.js";
import { FileConnectionResolver } from "./connection/index.js";
import { ExternalDataResolver } from "./ExternalDataResolver.js";
import { FileAnyResolver, FileResolver } from "./FileResolver.js";
import { MediaMutationResolver } from "./MediaMutationResolver.js";
import { MediaQueryResolver } from "./MediaQueryResolver.js";
import { MediaSettingsResolver } from "./MediaSettingsResolver.js";
import { MediaSourceResolver } from "./MediaSourceResolver.js";
import { S3DataResolver } from "./S3DataResolver.js";
import { createResolverRegistry } from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../../context/types.js";

export const getResolverRegistry = createResolverRegistry<ServiceContext>()({
  cdnConfiguration: CdnConfigurationResolver,
  cdnRoutingRule: CdnRoutingRuleResolver,
  file: FileResolver,
  mediaSource: MediaSourceResolver,
  s3Data: S3DataResolver,
  externalData: ExternalDataResolver,
  bucket: BucketResolver,
  cdnDeliveryPreview: CdnDeliveryPreviewResolver,
  mediaSettings: MediaSettingsResolver,
  fileConnection: FileConnectionResolver,
  mediaMutation: MediaMutationResolver,
  mediaQuery: MediaQueryResolver,
  fileUploadFromUrlJob: FileUploadFromUrlJobResolver,
  fileAny: FileAnyResolver,
});

export type ResolverRegistry = ReturnType<typeof getResolverRegistry>;
