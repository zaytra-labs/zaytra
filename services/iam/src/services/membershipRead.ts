import { sql } from "drizzle-orm";
import { snapshotRbacCatalog } from "@zaytra/rbac";
import { AuthorizationPolicy } from "../authorization/AuthorizationPolicy.js";
import type { Repository } from "../repositories/Repository.js";
import { projectDomainId } from "../authorization/accessScope.js";

// Authorization, readiness, count and page must all see the same commit.
export async function membershipRead<T>(
  repo: Pick<Repository, "txManager" | "authorization">,
  organizationId: string,
  userId: string,
  domains: readonly string[],
  read: (access: { canReadMembers: boolean; ready: (domain: string) => boolean }) => Promise<T>,
) {
  return repo.txManager.run(async () => {
    await repo.txManager
      .getConnection()
      .execute(sql`set transaction isolation level repeatable read, read only`);
    const state = await repo.authorization.readCurrent({
      tenant: { kind: "organizationId", organizationId },
      pairs: [...new Set(["org", ...domains])].map((domain) => ({ userId, domain })),
    });
    if (state.kind !== "ready") {
      return null;
    }
    const subject = state.snapshot.subjects.find((s) => s.userId === userId);
    if (!subject?.membership) {
      return null;
    }
    const policy = new AuthorizationPolicy(state.snapshot, snapshotRbacCatalog());
    const canReadMembers = await policy.allows({
      userId,
      request: { scope: { kind: "org", organizationId }, resource: "org.members", action: "read" },
    });
    const projects = new Set(state.snapshot.projects.map((p) => p.id));
    return read({
      canReadMembers,
      ready: (domain) => domain === "org" || projects.has(projectDomainId(domain) ?? ""),
    });
  });
}
