import { snapshotRbacCatalog } from "@zaytra/rbac";
import {
  parseResolvedAdminAccessContext,
  type ResolvedAdminAccessContext,
} from "./adminAccessContext.js";
export function parseResolvedAdminAccessContextEnvelope(
  value: unknown,
): ResolvedAdminAccessContext {
  if (
    !value ||
    typeof value !== "object" ||
    !("catalogFingerprint" in value) ||
    value.catalogFingerprint !== snapshotRbacCatalog().fingerprint
  ) {
    throw new Error("IAM and gateway RBAC catalogs differ");
  }
  if (!("result" in value)) {
    throw new Error("Missing admin context");
  }
  return parseResolvedAdminAccessContext(value.result);
}
