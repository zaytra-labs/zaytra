import { toOperationError } from "@zaytra/service-runtime";
/** Only source failures move an upload item to FAILED. */
export function isImageSourceFailure(error: unknown): boolean {
  return /^REMOTE_IMAGE_(TIMEOUT|TOO_LARGE|EMPTY|HTTP_STATUS|TYPE_UNSUPPORTED|REDIRECT_LIMIT|REDIRECT_INVALID|URL_NOT_ALLOWED|URL_INVALID|SOURCE_UNAVAILABLE)$/.test(
    toOperationError(error).code ?? "",
  );
}
