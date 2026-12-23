import { snapshotRbacCatalog, validateAuthorizeInput, type RbacCatalog } from "@zaytra/rbac";
import { z } from "zod";
import { AuthorizationPolicy } from "../authorization/AuthorizationPolicy.js";
import { scopeOf } from "../authorization/accessScope.js";
import type { TenantSelector } from "../authorization/authorizationSnapshot.js";
import type { AuthorizationStateReader } from "../repositories/authorization/AuthorizationStateReader.js";

type Tuple = Readonly<{ userId: string; domain?: string; resource: string; action: string }>;
const uuid = z.uuid();

/** Positional adapter shared by broker, local scripts and workflow decorators. */
export async function authorize(
  reader: Pick<AuthorizationStateReader, "readCurrent">,
  selection: { organizationId?: string; organizationName?: string },
  requests: readonly Tuple[],
  catalog: RbacCatalog = snapshotRbacCatalog(),
): Promise<boolean[]> {
  const results: boolean[] = requests.map(() => false);
  const { organizationId, organizationName } = selection;
  if (
    (organizationId !== undefined && !uuid.safeParse(organizationId).success) ||
    (organizationName !== undefined && !organizationName) ||
    (!organizationId && !organizationName)
  ) {
    return results;
  }
  const tenant: TenantSelector = organizationId
    ? { kind: "organizationId", organizationId, organizationName }
    : { kind: "organizationName", organizationName: organizationName! };
  const valid = requests.flatMap(({ userId, domain = "org", resource, action }, index) => {
    const check = validateAuthorizeInput({ domain, resource, action }, catalog);
    return userId && check.success ? [{ index, userId, ...check.data }] : [];
  });
  if (!valid.length) {
    return results;
  }
  const state = await reader.readCurrent({
    tenant,
    pairs: valid.map(({ userId, domain }) => ({ userId, domain })),
  });
  if (state.kind === "unavailable") {
    return results;
  }
  const policy = new AuthorizationPolicy(state.snapshot, catalog);
  const answers = await policy.allowsMany(
    valid.map(({ userId, domain, resource, action }) => ({
      userId,
      request: { scope: scopeOf(state.snapshot.organizationId, domain), resource, action },
    })),
  );
  valid.forEach(({ index }, i) => {
    results[index] = answers[i]!;
  });
  return results;
}
