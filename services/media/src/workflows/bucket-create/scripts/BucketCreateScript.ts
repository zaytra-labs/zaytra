import {
  BaseScript,
  ZodSchema,
  ValidationError,
  toUserErrors,
} from "../../../kernel/BaseScript.js";
import {
  bucketCreateSchema,
  type BucketCreateParams,
  type BucketCreateResult,
} from "../dto/BucketCreateDto.js";
import {
  allowedPrivateHosts,
  parsePublicAddress,
} from "../../../infrastructure/media/urlFetchPolicy.js";

export class BucketCreateScript extends BaseScript<BucketCreateParams, BucketCreateResult> {
  @ZodSchema(bucketCreateSchema)
  protected async execute(params: BucketCreateParams): Promise<BucketCreateResult> {
    const projectId = this.projectId;

    this.logger.info({ bucketName: params.bucketName, projectId }, "BucketCreateScript: starting");

    const endpointUrl = params.endpointUrl ? canonicalEndpoint(params.endpointUrl) : null;
    if (params.endpointUrl && !endpointUrl) {
      return failure(
        "endpointUrl",
        "INVALID_ENDPOINT_URL",
        "endpointUrl must be a public HTTPS origin without credentials, path, query or fragment",
      );
    }

    const bucket = await this.repository.bucket.create(projectId, {
      bucketName: params.bucketName,
      region: params.region,
      status: params.status,
      priority: params.priority,
      endpointUrl,
    });
    if (!bucket) {
      return failure("bucketName", "ALREADY_EXISTS", "This bucket name is already taken");
    }

    this.logger.info({ bucketId: bucket.id }, "BucketCreateScript: completed successfully");

    return {
      bucket: { id: bucket.id },
      userErrors: [],
    };
  }

  protected handleError(error: unknown): BucketCreateResult {
    if (error instanceof ValidationError) {
      return { bucket: null, userErrors: toUserErrors(error) };
    }
    throw error;
  }
}

function failure(field: string, code: string, message: string): BucketCreateResult {
  return { bucket: null, userErrors: [{ field: [field], code, message }] };
}

/** An endpoint is an HTTPS origin. Only an allowed development host may use HTTP. */
function canonicalEndpoint(value: string): string | null {
  const url = parsePublicAddress(value);
  return url?.pathname === "/" &&
    (url.protocol === "https:" || allowedPrivateHosts().has(url.hostname))
    ? url.origin
    : null;
}
