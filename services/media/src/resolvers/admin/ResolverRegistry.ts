import { FileUploadFromUrlJobResolver } from "./FileUploadFromUrlJobResolver.js";
import { FileConnectionResolver } from "./connection/index.js";
import { ExternalDataResolver } from "./ExternalDataResolver.js";
import { FileAnyResolver, FileResolver, PreparedFileResolver } from "./FileResolver.js";
import { MediaMutationResolver } from "./MediaMutationResolver.js";
import { MediaQueryResolver } from "./MediaQueryResolver.js";
import { MediaSourceResolver } from "./MediaSourceResolver.js";
import { S3DataResolver } from "./S3DataResolver.js";
import { createResolverRegistry } from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../../context/types.js";

export const getResolverRegistry = createResolverRegistry<ServiceContext>()({
  file: FileResolver,
  preparedFile: PreparedFileResolver,
  mediaSource: MediaSourceResolver,
  s3Data: S3DataResolver,
  externalData: ExternalDataResolver,
  fileConnection: FileConnectionResolver,
  mediaMutation: MediaMutationResolver,
  mediaQuery: MediaQueryResolver,
  fileUploadFromUrlJob: FileUploadFromUrlJobResolver,
  fileAny: FileAnyResolver,
});

export type ResolverRegistry = ReturnType<typeof getResolverRegistry>;
