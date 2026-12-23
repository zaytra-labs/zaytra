import { createHmac, timingSafeEqual } from "node:crypto";
import type { OperatorContext } from "@zaytra/request-context";
import type { Kernel } from "../kernel/Kernel.js";
import { operatorProfile } from "../repositories/user/operatorAccess.js";

function signature(key: string, data: string) {
  if (key.length < 32) {
    throw new Error("Missing Ops key");
  }
  return createHmac("sha256", key)
    .update("zaytra.ops.v1." + data)
    .digest();
}

export function signOperatorContext(key: string, claims: OperatorContext) {
  const encoded = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return encoded + "." + signature(key, encoded).toString("base64url");
}

export async function resolveOperatorContext(
  kernel: Kernel,
  key: string,
  service: string,
  { token, requestHash }: { token: string; requestHash: string },
): Promise<OperatorContext | null> {
  const parts = token.split(".");
  if (parts.length !== 2 || token.length > 12000) {
    return null;
  }
  const data = parts[0]!;
  const mac = Buffer.from(parts[1]!, "base64url");
  if (mac.length !== 32 || !timingSafeEqual(mac, signature(key, data))) {
    return null;
  }
  const claims = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as OperatorContext;
  if (
    claims.aud !== "urn:zaytra:ops" ||
    claims.mode !== "OPERATOR" ||
    claims.kind !== "operator" ||
    claims.instanceId !== kernel.workflow.instanceId ||
    claims.service !== service ||
    claims.requestHash !== requestHash ||
    claims.expiresAt <= Date.now() ||
    !(await kernel.applicationTokenValidation.verifyWorkflowGrant(claims))
  ) {
    return null;
  }
  const { target } = claims;
  if (
    target &&
    !(await kernel.repository.project.ownsWorkflowScope(target.organizationId, target.projectId))
  ) {
    return null;
  }
  const live = await operatorProfile(kernel.repository.txManager.getConnection(), claims.subject);
  if (
    !live ||
    live.epoch !== claims.roleEpoch ||
    live.role !== claims.role ||
    JSON.stringify(live.capabilities) !== JSON.stringify(claims.capabilities)
  ) {
    return null;
  }
  return claims;
}
